import contextlib
import http.client
import importlib.util
import json
from pathlib import Path
import socket
import sqlite3
import tempfile
import threading
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location('refbox_updater', Path(__file__).with_name('refbox-updater.py'))
updater_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(updater_module)

OLD, NEW = 'a' * 40, 'b' * 40
OLD_IMAGE = f'{updater_module.IMAGE}@sha256:' + '1' * 64
NEW_IMAGE = f'{updater_module.IMAGE}@sha256:' + '2' * 64
CANDIDATE = {'from': OLD, 'commit': NEW, 'image': NEW_IMAGE, 'notes': 'test release',
             'publishedAt': '2026-12-03T12:00:00Z', 'blocked': None}
ACCEPT = {'from': OLD, 'commit': NEW, 'image': NEW_IMAGE, 'actor': 'Test admin'}


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__('localhost', timeout=4)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.connect(self.path)


class Fixture(updater_module.Updater):
    def __init__(self, project, state):
        self.running_image = OLD_IMAGE
        self.operations = []
        self.fail_target = False
        self.migrate = False
        super().__init__(project, state)

    def current(self):
        return {'commit': OLD if self.running_image == OLD_IMAGE else NEW,
                'image': self.running_image, 'id': 'container', 'healthy': True}

    def published_candidate(self, current):
        return CANDIDATE if current == OLD else None

    def compose(self, *args, **_):
        self.operations.append(args[0])

    def health(self, image):
        return OLD if image == OLD_IMAGE else NEW

    def launch(self, image):
        self.operations.append('launch-old' if image == OLD_IMAGE else 'launch-target')
        self.running_image = image
        if image == NEW_IMAGE and self.migrate:
            with sqlite3.connect(self.data / 'refbox.db') as db:
                db.execute('CREATE TABLE extra_schema (id INTEGER)')

    def wait_for_health(self, image):
        if image == NEW_IMAGE and self.fail_target:
            raise updater_module.UpdateError('候选容器未通过检查。')
        return self.health(image)


class TestUpdates(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='rfb-', dir='/tmp')
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name)
        self.state = self.project / 'state'
        self.state.mkdir()
        data = self.project / 'data'
        data.mkdir()
        self.database = data / 'refbox.db'
        with sqlite3.connect(self.database) as db:
            db.executescript("CREATE TABLE prompts (id INTEGER); INSERT INTO prompts VALUES (17);")
        self.updater = Fixture(self.project, self.state)

    def req(self, path, method='GET', body=None):
        with contextlib.closing(UnixConnection(str(path))) as connection:
            connection.request(method, '/updates', json.dumps(body) if body is not None else None)
            with connection.getresponse() as response:
                return response.status, json.load(response)

    def test_view_and_explicit_acceptance_over_unix_socket(self):
        path = self.project / 'control.sock'
        with updater_module.Server(str(path), updater_module.Handler) as server:
            server.updater = self.updater
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                status, body = self.req(path)
                self.assertEqual(status, 200)
                self.assertEqual(body['candidate']['commit'], NEW)
                self.assertEqual(body['history'], [])
                self.assertEqual(self.req(path, 'POST', {**ACCEPT, 'image': OLD_IMAGE})[0], 409)
                self.assertEqual(self.req(path)[1]['history'], [])
                self.assertEqual(self.updater.operations, [])
                status, accepted = self.req(path, 'POST', ACCEPT)
                self.assertEqual(status, 202)
                self.assertEqual(self.req(path, 'POST', ACCEPT)[0], 409)
                record = self.req(path)[1]['history'][0]
                self.assertEqual((record['id'], record['status'], record['actor']),
                                 (accepted['id'], 'queued', 'Test admin'))
            finally:
                server.shutdown()
                thread.join()

    def run_update(self):
        job_id = self.updater.queue(ACCEPT)['id']
        with self.updater.history_db() as db:
            job = db.execute('SELECT * FROM updates WHERE id=?', (job_id,)).fetchone()
        self.updater.set_job(job_id, status='running')

        def docker(*args, **_):
            if args[1] == 'info':
                return str(self.project)
            if args[1] == 'pull':
                self.updater.operations.append('pull')
                return ''
            if args[-1] == '{{.Size}}':
                return '1000'
            if args[-1] == '{{json .Config.Labels}}':
                return json.dumps({'org.opencontainers.image.revision': NEW, 'io.refbox.update-protocol': '1'})
            self.fail(f'Unexpected Docker command {args}')

        with patch.object(updater_module, 'shell', side_effect=docker):
            self.updater.update(job)
        return self.updater.status()['history'][0]

    def test_accepted_update_preserves_backup_and_history(self):
        row = self.run_update()
        self.assertEqual((row['status'], row['current'], row['backup']), ('succeeded', NEW, True))
        self.assertEqual(self.updater.operations, ['pull', 'stop', 'launch-target'])
        saved = self.state / 'backups' / row['id'] / 'refbox.db'
        with sqlite3.connect(saved) as db:
            self.assertEqual(db.execute('SELECT id FROM prompts').fetchone()[0], 17)
        self.assertEqual(Fixture(self.project, self.state).status()['history'][0], row)

    def test_unhealthy_target_rolls_back_when_schema_matches(self):
        self.updater.fail_target = True
        row = self.run_update()
        self.assertEqual((row['status'], row['current']), ('rolled_back', OLD))
        self.assertEqual(self.updater.operations, ['pull', 'stop', 'launch-target', 'stop', 'launch-old'])
        self.assertIn('未通过', row['detail'])

    def test_changed_database_is_preserved_after_failed_health_check(self):
        self.updater.fail_target = self.updater.migrate = True
        row = self.run_update()
        self.assertEqual((row['status'], row['backup']), ('attention', True))
        self.assertNotIn('launch-old', self.updater.operations)
        with sqlite3.connect(self.database) as db:
            db.execute('SELECT * FROM extra_schema')

    def test_running_background_tasks_leave_current_container_up(self):
        with sqlite3.connect(self.database) as db:
            db.executescript("CREATE TABLE generation_jobs (status TEXT); INSERT INTO generation_jobs VALUES ('RUNNING');")
        row = self.run_update()
        self.assertEqual((row['status'], row['current']), ('failed', OLD))
        self.assertEqual(self.updater.operations, [])

    def test_restart_preserves_interrupted_operation(self):
        job_id = self.updater.queue(ACCEPT)['id']
        self.updater.set_job(job_id, status='running', phase='switch')
        recovered = Fixture(self.project, self.state).status()['history'][0]
        self.assertEqual((recovered['id'], recovered['status'], recovered['current']), (job_id, 'attention', OLD))

    def test_compare_checks_full_range_and_both_sides_of_rename(self):
        fixture = {
            'releases?per_page=30': [{'prerelease': True, 'draft': False, 'tag_name': f'refbox-candidate-{NEW}',
                                     'published_at': CANDIDATE['publishedAt'], 'assets': [{'name': 'refbox-candidate.json'}]}],
            'refbox-candidate.json': {'schemaVersion': 1, 'commit': NEW, 'platform': 'linux/amd64', 'image': NEW_IMAGE},
            'per_page=100': {'status': 'ahead', 'total_commits': 1, 'commits': [{'commit': {'message': 'docs change'}}],
                             'files': [{'filename': 'docs/index.md', 'previous_filename': 'src/db/index.ts'}]},
        }
        with patch.object(updater_module, 'github', side_effect=lambda url: next(v for k, v in fixture.items() if url.endswith(k))):
            self.assertIn('数据库', self.updater.find_candidate(OLD)['blocked'])
            fixture['per_page=100']['files'][0].pop('previous_filename')
            self.assertIsNone(self.updater.find_candidate(OLD)['blocked'])
            fixture['per_page=100']['total_commits'] = 101
            self.assertIn('跨度', self.updater.find_candidate(OLD)['blocked'])

    def test_compose_keeps_existing_override_before_update_overlay(self):
        override = self.project / 'docker-compose.override.yml'
        override.touch()
        with patch.object(updater_module, 'shell') as docker:
            updater_module.Updater.compose(self.updater, 'ps')
        args = docker.call_args.args
        files = [args[i + 1] for i, option in enumerate(args) if option == '-f']
        self.assertEqual(files, [str(self.project / 'docker-compose.yml'), str(override),
                                 str(self.project / 'deploy/compose.updates.yml')])


if __name__ == '__main__':
    unittest.main()
