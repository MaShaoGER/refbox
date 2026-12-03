#!/usr/bin/env python3
"""Run the host side of RefBox updates. The application talks to a Unix socket."""

import argparse
import contextlib
import datetime
import fcntl
import http.server
import json
import os
from pathlib import Path
import re
import shutil
import socketserver
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request
import uuid


REPO = 'MaShaoGER/refbox'
IMAGE = 'ghcr.io/mashaoger/refbox'
COMMIT = re.compile(r'[a-f0-9]{40}')
DIGEST_IMAGE = re.compile(re.escape(IMAGE) + r'@sha256:[a-f0-9]{64}')
REVIEW_PATH = re.compile(
    r'^(src/db/|drizzle/|drizzle\.config\.|src/lib/storage/|'
    r'src/lib/(paths|crypto)\.ts$|docker-compose(?:[.-].*)?\.ya?ml$|'
    r'deploy/(compose\.updates\.yml|refbox-updater\.(py|service))$)'
)


class UpdateError(Exception):
    pass


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')


def shell(*args, env=None, timeout=25):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=timeout, env=env, check=True)
        return result.stdout.strip()
    except (subprocess.SubprocessError, OSError) as error:
        # Docker output can contain paths, proxy credentials, or container configuration.
        print(f'{args[0]} command failed ({type(error).__name__})', file=sys.stderr, flush=True)
        raise UpdateError('宿主机命令执行失败，请查看更新器日志。') from error


def github(url):
    req = urllib.request.Request(url, headers={
        'User-Agent': 'RefBox-Updater/1',
        'Accept': 'application/vnd.github+json',
    })
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            return json.loads(response.read(4_194_304))
    except (OSError, ValueError) as error:
        raise UpdateError('无法获取 GitHub 候选信息，请稍后重试。') from error


def atomic_text(path, content):
    temporary = path.with_suffix('.tmp')
    with temporary.open('w', encoding='utf-8') as stream:
        stream.write(content)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)
    descriptor = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


class Updater:
    def __init__(self, project, state):
        self.project = project
        self.state = state
        self.data = (project / 'data').resolve()
        self.image_file = state / 'image.env'
        self.lock = threading.Lock()
        self.cache = None
        self.work = threading.Event()
        with self.history_db() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS updates (
                    id TEXT PRIMARY KEY, actor TEXT NOT NULL, origin TEXT NOT NULL,
                    target TEXT NOT NULL, image TEXT NOT NULL, status TEXT NOT NULL,
                    phase TEXT NOT NULL, detail TEXT, started_at TEXT NOT NULL,
                    finished_at TEXT, current TEXT, backup INTEGER NOT NULL DEFAULT 0
                );
                CREATE UNIQUE INDEX IF NOT EXISTS one_active_update ON updates ((1))
                    WHERE status IN ('queued', 'running');
            ''')
            interrupted = db.execute("SELECT id FROM updates WHERE status = 'running'").fetchone()
        if interrupted:
            try:
                current = self.current()['commit']
            except UpdateError:
                current = None
            self.set_job(interrupted['id'], status='attention', current=current, finished_at=now(),
                         detail='宿主机更新器在执行中重启，请核对当前容器和备份。')

    @contextlib.contextmanager
    def history_db(self):
        with contextlib.closing(sqlite3.connect(self.state / 'updates.sqlite')) as db:
            db.row_factory = sqlite3.Row
            with db:
                yield db

    def compose(self, *args, timeout=25):
        env = os.environ.copy()
        env.pop('REFBOX_UPDATE_IMAGE', None)
        env_files = ['--env-file', str(self.project / '.env')] if (self.project / '.env').is_file() else []
        compose_files = ['-f', str(self.project / 'docker-compose.yml')]
        override = self.project / 'docker-compose.override.yml'
        if override.is_file():
            compose_files += ['-f', str(override)]
        compose_files += ['-f', str(self.project / 'deploy/compose.updates.yml')]
        return shell('docker', 'compose', '--project-directory', str(self.project), *env_files,
                     '--env-file', str(self.image_file), *compose_files, *args, env=env, timeout=timeout)

    def current(self):
        container = self.compose('ps', '--all', '-q', 'refbox')
        if not container or '\n' in container:
            raise UpdateError('找不到受更新器管理的 RefBox 容器。')
        details = json.loads(shell('docker', 'inspect', container))[0]
        config = details['Config']
        labels = config['Labels'] or {}
        commit, image = labels.get('org.opencontainers.image.revision', ''), config['Image']
        storage = any(mount['Destination'] == '/app/data' and Path(mount['Source']).resolve() == self.data
                      for mount in details['Mounts'])
        if not COMMIT.fullmatch(commit) or not DIGEST_IMAGE.fullmatch(image) or not storage:
            raise UpdateError('当前容器尚未完成候选镜像和数据目录的接入。')
        status = details['State']
        health = status.get('Health', {}).get('Status')
        return {'commit': commit, 'image': image, 'id': container,
                'healthy': status['Running'] and health == 'healthy',
                'unhealthy': health == 'unhealthy' or status.get('Status') in ('exited', 'dead')}

    def published_candidate(self, current):
        with self.lock:
            if self.cache and self.cache[0] == current and time.monotonic() < self.cache[1]:
                return self.cache[2]
            candidate = self.find_candidate(current)
            self.cache = (current, time.monotonic() + 90, candidate)
            return candidate

    def find_candidate(self, current):
        api = f'https://api.github.com/repos/{REPO}'
        releases = github(f'{api}/releases?per_page=30')
        candidates = sorted((item for item in releases if item.get('prerelease') and not item.get('draft')
                             and re.fullmatch(r'refbox-candidate-[a-f0-9]{40}', item.get('tag_name', ''))),
                            key=lambda item: item.get('created_at') or item.get('published_at') or '', reverse=True)
        if not candidates:
            return None
        release = candidates[0]
        tag = release['tag_name']
        commit = tag.removeprefix('refbox-candidate-')
        if commit == current:
            return None
        if not any(asset.get('name') == 'refbox-candidate.json' for asset in release.get('assets', [])):
            raise UpdateError('最新候选缺少镜像清单。')
        manifest = github(f'https://github.com/{REPO}/releases/download/{tag}/refbox-candidate.json')
        if (manifest.get('schemaVersion') != 1 or manifest.get('commit') != commit
                or manifest.get('platform') != 'linux/amd64'
                or not DIGEST_IMAGE.fullmatch(manifest.get('image', ''))):
            raise UpdateError('最新候选清单与发布记录不匹配。')
        comparison = github(f'{api}/compare/{current}...{commit}?per_page=100')
        if comparison.get('status') in ('behind', 'identical'):
            return None
        files = comparison.get('files')
        commits = comparison.get('commits')
        blocked = None
        if comparison.get('status') != 'ahead' or not isinstance(files, list) or not isinstance(commits, list):
            blocked = '无法确认当前版本与候选版本的继承关系。'
        elif len(files) >= 300 or len(commits) != comparison.get('total_commits'):
            blocked = '版本跨度超出自动检查范围，请在宿主机核对变更。'
        elif (any(REVIEW_PATH.match(file.get(key, '')) for file in files for key in ('filename', 'previous_filename'))
              or any(re.search(r'^RefBox-Migration:', row['commit']['message'], re.I | re.M) for row in commits)):
            blocked = '该版本涉及数据库、存储或部署配置变更，请先在宿主机核对升级与恢复步骤。'
        return {'from': current, 'commit': commit, 'image': manifest['image'], 'blocked': blocked,
                'notes': str(manifest.get('commitMessage', ''))[:6000], 'publishedAt': release['published_at']}

    def status(self):
        candidate, current, notice = None, None, None
        with self.history_db() as db:
            rows = db.execute('SELECT * FROM updates ORDER BY started_at DESC, rowid DESC LIMIT 50').fetchall()
        active = any(row['status'] in ('queued', 'running') for row in rows)
        try:
            installed = self.current()
            current = installed['commit']
            if not active:
                if installed['healthy']:
                    candidate = self.published_candidate(current)
                else:
                    notice = '当前容器未通过健康检查，请先在宿主机核对。'
        except UpdateError as error:
            if not active:
                notice = str(error)
        return {'enabled': True, 'current': current, 'candidate': candidate, 'notice': notice, 'history': [
            {'id': row['id'], 'actor': row['actor'], 'from': row['origin'], 'target': row['target'],
             'current': row['current'], 'status': row['status'], 'phase': row['phase'], 'detail': row['detail'],
             'backup': bool(row['backup']), 'startedAt': row['started_at'], 'finishedAt': row['finished_at']}
            for row in rows
        ]}

    def queue(self, payload):
        current = self.current()
        if not current['healthy'] or payload.get('from') != current['commit']:
            raise UpdateError('当前版本或运行状态已变化，请刷新后重试。')
        candidate = self.published_candidate(current['commit'])
        if not candidate or any(payload.get(key) != candidate[key] for key in ('commit', 'image')):
            raise UpdateError('候选版本已变化，请刷新后重试。')
        if candidate['blocked']:
            raise UpdateError(candidate['blocked'])
        actor = payload.get('actor')
        if not isinstance(actor, str) or not actor.strip() or len(actor) > 200:
            raise UpdateError('无法记录更新发起人。')
        identifier = uuid.uuid4().hex
        with self.history_db() as db:
            try:
                db.execute('''INSERT INTO updates (id,actor,origin,target,image,status,phase,started_at,current)
                              VALUES (?,?,?,?,?,'queued','preflight',?,?)''',
                           (identifier, actor, current['commit'], candidate['commit'], candidate['image'], now(), current['commit']))
            except sqlite3.IntegrityError as error:
                raise UpdateError('已有更新任务，请查看更新记录。') from error
        return {'id': identifier}

    def set_job(self, identifier, **fields):
        statement = ', '.join(f'{field} = ?' for field in fields)
        with self.history_db() as db:
            db.execute(f'UPDATE updates SET {statement} WHERE id = ?', (*fields.values(), identifier))

    def health(self, image):
        current = self.current()
        if current['image'] != image or not current['healthy']:
            raise UpdateError('容器未以指定镜像通过健康检查。')
        result = shell('docker', 'exec', current['id'], 'node', '-e',
                       "fetch('http://127.0.0.1:3000/api/setup/status', {signal: AbortSignal.timeout(3000)})"
                       ".then(async r => { if (!r.ok || (await r.json()).initialized !== true) process.exit(1) })"
                       ".catch(() => process.exit(1))")
        return current['commit']

    def launch(self, image):
        atomic_text(self.image_file, f'REFBOX_UPDATE_IMAGE={image}\n')
        self.compose('up', '-d', '--no-deps', '--no-build', '--pull', 'never', 'refbox', timeout=60)

    def wait_for_health(self, image):
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            current = self.current()
            if current['image'] != image:
                raise UpdateError('运行中的镜像与更新目标不一致。')
            if current['healthy']:
                return self.health(image)
            if current['unhealthy']:
                raise UpdateError('候选容器未通过健康检查。')
            time.sleep(2)
        raise UpdateError('容器未在 90 秒内通过健康检查。')

    def sqlite(self, source=None):
        return sqlite3.connect((source or self.data / 'refbox.db').as_uri() + '?mode=ro', uri=True, timeout=5)

    def pending_work(self):
        with contextlib.closing(self.sqlite()) as db:
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            return any(db.execute(f"SELECT 1 FROM {table} WHERE status IN ('PENDING','QUEUED','RUNNING') LIMIT 1").fetchone()
                       for table in ('generation_jobs', 'background_tasks') if table in tables)

    def backup(self, identifier):
        directory = self.state / 'backups' / identifier
        directory.mkdir(mode=0o700, parents=True)
        path = directory / 'refbox.db'
        with contextlib.closing(self.sqlite()) as source, contextlib.closing(sqlite3.connect(path)) as target:
            source.backup(target)
            if target.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                raise UpdateError('SQLite 快照完整性检查失败。')
        return path

    def schema(self, source=None):
        with contextlib.closing(self.sqlite(source)) as db:
            return (db.execute('PRAGMA user_version').fetchone()[0],
                    db.execute('SELECT type, name, sql FROM sqlite_master ORDER BY type, name').fetchall())

    def update(self, job):
        identifier, image = job['id'], job['image']
        current, old_image, backup = job['origin'], None, None
        phase, status, detail, stopped = 'preflight', 'failed', None, False
        try:
            installed = self.current()
            if not installed['healthy'] or installed['commit'] != current:
                raise UpdateError('当前容器已变化，请重新确认更新。')
            old_image = installed['image']
            self.health(old_image)
            if self.pending_work():
                raise UpdateError('仍有生图或后台任务，请等任务完成后重试。')
            docker_root = shell('docker', 'info', '--format', '{{.DockerRootDir}}')
            old_size = int(shell('docker', 'image', 'inspect', old_image, '--format', '{{.Size}}'))
            if shutil.disk_usage(docker_root).free < old_size * 2 + 256 * 1024**2:
                raise UpdateError('Docker 数据盘空间不足。')
            phase = 'pull'
            self.set_job(identifier, phase=phase)
            shell('docker', 'pull', '--platform', 'linux/amd64', image, timeout=600)
            labels = json.loads(shell('docker', 'image', 'inspect', image, '--format', '{{json .Config.Labels}}')) or {}
            if labels.get('org.opencontainers.image.revision') != job['target'] or labels.get('io.refbox.update-protocol') != '1':
                raise UpdateError('目标镜像的版本或更新协议不匹配。')
            phase = 'backup'
            self.set_job(identifier, phase=phase)
            if self.pending_work():
                raise UpdateError('仍有生图或后台任务，请等任务完成后重试。')
            if shutil.disk_usage(self.state).free < (self.data / 'refbox.db').stat().st_size * 2 + 64 * 1024**2:
                raise UpdateError('SQLite 备份空间不足。')
            stopped = True
            self.compose('stop', 'refbox', timeout=45)
            backup = self.backup(identifier)
            self.set_job(identifier, backup=1)
            phase = 'switch'
            self.set_job(identifier, phase=phase)
            self.launch(image)
            phase = 'health'
            self.set_job(identifier, phase=phase)
            current = self.wait_for_health(image)
            status = 'succeeded'
        except Exception as error:
            detail = str(error) if isinstance(error, UpdateError) else '宿主机更新失败，请查看更新器日志。'
            if not isinstance(error, UpdateError):
                print(type(error).__name__, file=sys.stderr, flush=True)
            if stopped:
                try:
                    self.compose('stop', 'refbox', timeout=45)
                    if backup and self.schema(backup) != self.schema():
                        raise UpdateError('业务库结构已变化，已保留快照，需在宿主机恢复。')
                    self.launch(old_image)
                    current = self.wait_for_health(old_image)
                    status = 'rolled_back' if phase in ('switch', 'health') else 'failed'
                except Exception as recovery:
                    status = 'attention'
                    current = None
                    detail += ' ' + (str(recovery) if isinstance(recovery, UpdateError) else '回滚失败，请在宿主机核对。')
        self.set_job(identifier, status=status, phase=phase, current=current, detail=detail, finished_at=now())

    def worker(self):
        while True:
            self.work.wait(timeout=3)
            self.work.clear()
            with self.history_db() as db:
                job = db.execute("SELECT * FROM updates WHERE status = 'queued'").fetchone()
            if job:
                self.set_job(job['id'], status='running')
                self.update(job)


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


class Handler(http.server.BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(28)
        super().setup()

    def reply(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_updates(self, method):
        if self.path != '/updates':
            self.reply(404, {'error': '页面不存在。'})
            return
        updater = self.server.updater
        try:
            if method == 'GET':
                result, status = updater.status(), 200
            else:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 2048:
                    raise ValueError('Invalid content length')
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError('Invalid content')
                result, status = updater.queue(body), 202
        except UpdateError as error:
            result, status = {'error': str(error)}, 409
        except (ValueError, UnicodeError):
            result, status = {'error': '更新请求格式无效。'}, 400
        except Exception as error:
            print(type(error).__name__, file=sys.stderr, flush=True)
            result, status = {'error': '宿主机更新器暂不可用。'}, 503
        try:
            self.reply(status, result)
        finally:
            if status == 202:
                updater.work.set()

    def do_GET(self):
        self.handle_updates('GET')

    def do_POST(self):
        self.handle_updates('POST')

    def log_message(self, *_):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', required=True, type=Path)
    parser.add_argument('--socket-gid', default=1000, type=int)
    args = parser.parse_args()
    os.umask(0o077)
    project = args.project.resolve()
    state = project / '.refbox-update'
    control = state / 'control'
    control.mkdir(mode=0o750, parents=True, exist_ok=True)
    os.chown(control, -1, args.socket_gid)
    control.chmod(0o750)
    socket_path = control / 'update.sock'
    with (state / 'updater.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        updater = Updater(project, state)
        socket_path.unlink(missing_ok=True)
        with Server(str(socket_path), Handler) as server:
            server.updater = updater
            os.chown(socket_path, -1, args.socket_gid)
            socket_path.chmod(0o660)
            threading.Thread(target=updater.worker, daemon=True).start()
            server.serve_forever()


if __name__ == '__main__':
    main()
