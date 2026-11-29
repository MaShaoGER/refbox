import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { getDb } from "@/db";
import { mediaAssets, prompts } from "@/db/schema";
import { generateId, sha256Hex } from "@/lib/crypto";
import { ensureDataDirs, getThumbsDir, getUploadsDir } from "@/lib/paths";
import { setPromptTags } from "@/lib/prompts-service";
import type { PromptCategory, Visibility } from "@/types/api";

interface DemoTemplate {
  code: string;
  title: string;
  englishLabel: string;
  subtitleLabel: string;
  category: PromptCategory;
  visibility: Visibility;
  aspectRatio: string;
  width: number;
  height: number;
  modelHint: string;
  isFeatured: boolean;
  copyCount: number;
  tags: string[];
  promptZh: string;
  promptEn: string;
  negativePrompt: string;
  notes: string;
  palette: [string, string, string, string]; // bg1, bg2, accent1, accent2
  motif: "pose-turn" | "pose-sit" | "pose-runway" | "outfit-trench" | "outfit-tech" | "outfit-silk" | "subject-editorial" | "subject-silver" | "scene-neon" | "scene-concrete" | "full-rooftop" | "full-darkroom";
}

const DEMO_TEMPLATES: DemoTemplate[] = [
  {
    code: "01",
    title: "都市街拍回眸动态",
    englishLabel: "STREET MOTION // TURN BACK",
    subtitleLabel: "POSE REFERENCE · 85MM F/1.8",
    category: "POSE",
    visibility: "PUBLIC",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Gemini 2.5 Flash Image / Flux.1 Dev",
    isFeatured: true,
    copyCount: 128,
    tags: ["回眸", "街拍", "动态姿势", "自然光"],
    promptZh:
      "全身时尚街拍姿势，人物沿城市人行道前行瞬间自然回眸，肩部微微侧转，发丝随风轻扬，右手轻提包带，重心落在前脚，85mm 浅景深抓拍感，自然午后侧逆光。",
    promptEn:
      "Full-body street fashion pose, model walking forward on a city sidewalk and looking back over the shoulder naturally, subtle torso twist, hair catching gentle breeze, hand resting on shoulder bag strap, weight shifted on front foot, candid 85mm f/1.8 depth of field, warm afternoon rim light.",
    negativePrompt:
      "stiff posture, awkward anatomy, extra limbs, distorted hands, overly airbrushed skin, watermark",
    notes: "适合作为三槽位生图的「姿势参考」，与风衣或街头叠穿服装搭配效果最佳。",
    palette: ["#0f1117", "#1e1b2e", "#a855f7", "#f472b6"],
    motif: "pose-turn",
  },
  {
    code: "02",
    title: "暗调影棚坐姿轮廓",
    englishLabel: "NOIR STUDIO // SEATED LINE",
    subtitleLabel: "POSE REFERENCE · RIM LIGHTING",
    category: "POSE",
    visibility: "PUBLIC",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Flux.1 Pro / Midjourney v6.1",
    isFeatured: false,
    copyCount: 86,
    tags: ["影棚", "坐姿", "轮廓光", "极简"],
    promptZh:
      "暗调极简影棚全身坐姿，模特斜坐于低矮亚克力高脚凳上，一条腿自然垂落，另一条腿微曲交叠，手肘轻撑膝盖，眼神冷静平视镜头，单侧硬轮廓光勾勒修长肩颈与肢体线条。",
    promptEn:
      "Moody minimalist studio seated pose, model perched diagonally on a low matte black stool, one leg extended toward camera to elongate silhouette, other leg gently bent, elbow resting on knee, calm direct gaze, crisp rim light sculpting shoulder and posture lines.",
    negativePrompt:
      "cluttered background, harsh blown highlights, hunched spine, unnatural leg proportions, text",
    notes: "高对比影棚构图，适合人像测试与冷峻时尚风格。",
    palette: ["#090b10", "#171c26", "#38bdf8", "#818cf8"],
    motif: "pose-sit",
  },
  {
    code: "03",
    title: "高定秀场叉腰定格",
    englishLabel: "RUNWAY FINALE // POWER STANCE",
    subtitleLabel: "POSE REFERENCE · AUTH ONLY",
    category: "POSE",
    visibility: "AUTH_ONLY",
    aspectRatio: "2:3",
    width: 840,
    height: 1260,
    modelHint: "GPT-Image-1 / Gemini 2.5",
    isFeatured: false,
    copyCount: 54,
    tags: ["秀场", "高定", "定格姿势", "全身"],
    promptZh:
      "高定时装周 T 台定点站姿，单手自然叉腰，重心轻压单侧髋部形成利落 S 曲线，下巴微抬，低机位微仰拍突出修长腿部比例与服装下摆张力，背景虚化秀场追光。",
    promptEn:
      "Haute couture runway stop-pose, one hand resting confidently on hip creating a clean editorial S-curve, weight shifted onto back leg, chin subtly lifted, low-angle full-length framing accentuating garment drape and silhouette, soft runway spotlight bokeh.",
    negativePrompt:
      "flat lighting, awkward hand placement, cropped feet, motion blur, crowd distraction",
    notes: "仅登录后可见的团队内部秀场姿势基准卡。",
    palette: ["#110e18", "#26182c", "#f59e0b", "#fb7185"],
    motif: "pose-runway",
  },
  {
    code: "04",
    title: "法式极简风衣叠穿",
    englishLabel: "PARISIENNE // TRENCH LAYERING",
    subtitleLabel: "OUTFIT REFERENCE · WOOL & SILK",
    category: "OUTFIT",
    visibility: "PUBLIC",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Gemini 2.5 Flash Image / GPT-Image-1",
    isFeatured: true,
    copyCount: 164,
    tags: ["风衣", "法式极简", "秋季穿搭", "高级感"],
    promptZh:
      "法式极简秋季叠穿造型：沙米色垂坠感长款双排扣风衣，内搭炭灰色细针织高领衫与燕麦色高腰阔腿西裤，黑色细皮带勾勒腰线，极简金属耳圈与手提皮革托特包，面料褶皱与羊毛质感清晰细腻。",
    promptEn:
      "Minimalist Parisian autumn layered outfit: fluid sand-beige oversized double-breasted trench coat worn open over a charcoal fine-knit turtleneck and tailored oatmeal wide-leg trousers, slim black leather belt, sculptural gold hoops, structured matte leather tote, crisp textile weave and natural fabric drape.",
    negativePrompt:
      "cheap shiny polyester, messy wrinkles, logos, busy patterns, mismatched accessories",
    notes: "高频复用的经典日常通勤穿搭卡，面料细节表现极佳。",
    palette: ["#141210", "#29221a", "#d6b27c", "#f59e0b"],
    motif: "outfit-trench",
  },
  {
    code: "05",
    title: "机能赛博哑光夹克",
    englishLabel: "TECHWEAR // MATTE SHELL 05",
    subtitleLabel: "OUTFIT REFERENCE · GORE-TEX",
    category: "OUTFIT",
    visibility: "PUBLIC",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Flux.1 Dev / Gemini 2.5",
    isFeatured: false,
    copyCount: 97,
    tags: ["机能风", "赛博", "哑光黑", "立体剪裁"],
    promptZh:
      "都市机能风立体剪裁外套：哑光曜石黑防风压胶硬壳夹克，不对称高领防风门襟、磁吸扣具与隐藏式斜插拉链口袋，搭配多袋立体剪裁工装长裤与厚底机能靴，局部反光压条在冷光下呈现克制金属光泽。",
    promptEn:
      "Urban techwear architectural outerwear: matte obsidian waterproof taped-seam shell jacket with asymmetric high storm collar, magnetic fidlock buckles, concealed waterproof zippers, articulated multi-pocket cargo pants, chunky monochrome tactical boots, subtle reflective seam piping.",
    negativePrompt:
      "neon clutter, exaggerated cosplay armor, plastic shine, blurry fasteners, deformed straps",
    notes: "适合搭配雨夜霓虹或工业混凝土场景。",
    palette: ["#090d12", "#11202c", "#06b6d4", "#22d3ee"],
    motif: "outfit-tech",
  },
  {
    code: "06",
    title: "新中式真丝盘扣长裙",
    englishLabel: "NEO-ORIENTAL // SILK DRAPE",
    subtitleLabel: "OUTFIT REFERENCE · AUTH ONLY",
    category: "OUTFIT",
    visibility: "AUTH_ONLY",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Gemini 2.5 Flash Image / Kolors",
    isFeatured: false,
    copyCount: 73,
    tags: ["新中式", "真丝", "东方美学", "高定"],
    promptZh:
      "新中式现代极简礼服：烟雨青灰重磅真丝立领斜襟长裙，手工同色系精致盘扣与隐约竹叶暗纹提花，修身剪裁配合自然垂坠裙摆，外搭半透明轻纱短披肩，温润珍珠耳坠点缀，克制雅致的东方高级感。",
    promptEn:
      "Contemporary neo-Chinese silk dress: misty celadon-grey heavy mulberry silk mandarin-collar gown with refined tonal frog-knot closures and subtle woven bamboo jacquard texture, clean architectural tailoring, sheer silk-organza cropped capelet, understated pearl drop earrings.",
    negativePrompt:
      "costume theatrical makeup, overly saturated red gold, cluttered embroidery, stiff fabric",
    notes: "登录成员可复用的东方高定材质提示词。",
    palette: ["#0e1413", "#1b2a27", "#34d399", "#a7f3d0"],
    motif: "outfit-silk",
  },
  {
    code: "07",
    title: "清冷感亚裔杂志模特",
    englishLabel: "SUBJECT 07 // EDITORIAL MUSE",
    subtitleLabel: "SUBJECT REFERENCE · NATURAL SKIN",
    category: "SUBJECT",
    visibility: "PUBLIC",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Gemini 2.5 Flash Image / Flux.1 Pro",
    isFeatured: true,
    copyCount: 215,
    tags: ["人物", "清冷感", "杂志人像", "皮肤质感"],
    promptZh:
      "24岁东亚女性时尚杂志模特，立体流畅的骨相与柔和下颌线，清澈丹凤眼、原生野生眉与极淡裸妆，保留真实细腻的皮肤纹理与淡淡雀斑，中分顺滑黑长发微带空气层次，沉静克制的眼神，柔光箱人像棚拍质感。",
    promptEn:
      "24-year-old East Asian female editorial fashion model, sculptural bone structure and clean jawline, calm expressive dark eyes, natural feathered brows, barely-there translucent makeup preserving realistic skin pores and micro-texture, sleek center-parted raven hair with soft movement, medium-format studio portrait clarity.",
    negativePrompt:
      "plastic doll skin, heavy beauty filter, exaggerated anime eyes, uncanny symmetry, glossy forehead",
    notes: "高频用作「人物槽位」锚点，保持五官一致性表现稳定。",
    palette: ["#121016", "#231d2b", "#e879f9", "#c084fc"],
    motif: "subject-editorial",
  },
  {
    code: "08",
    title: "银发未来感实验人像",
    englishLabel: "SUBJECT 08 // CHROME SILVER",
    subtitleLabel: "SUBJECT REFERENCE · AVANT-GARDE",
    category: "SUBJECT",
    visibility: "PUBLIC",
    aspectRatio: "4:5",
    width: 960,
    height: 1200,
    modelHint: "Flux.1 Dev / Midjourney v6.1",
    isFeatured: false,
    copyCount: 91,
    tags: ["银发", "未来感", "前卫人像", "冷调"],
    promptZh:
      "中性气质实验时尚模特，冷调铂金银白层次短发，精致冷白肤色配合细微金属光泽眼妆，冷冽清澈的灰蓝色瞳孔，佩戴极简液态银耳骨夹，冷白柔光与淡青色反光在颧骨处形成高定美妆杂志质感。",
    promptEn:
      "Androgynous avant-garde editorial model, layered platinum-silver textured short hair, porcelain skin with subtle liquid-chrome inner corner highlight, cool grey-blue eyes, sculptural silver ear cuff, crisp cool studio key light with faint cyan specular reflection on cheekbones.",
    negativePrompt:
      "messy wig texture, muddy skin tones, sci-fi wires on face, over-sharpened artifacts",
    notes: "适合赛博、前卫配饰和极简冷色调大片。",
    palette: ["#0b0f17", "#182235", "#94a3b8", "#60a5fa"],
    motif: "subject-silver",
  },
  {
    code: "09",
    title: "雨夜东京霓虹巷道",
    englishLabel: "SCENE 09 // RAINY SHINJUKU",
    subtitleLabel: "SCENE REFERENCE · ANAMORPHIC 16:9",
    category: "SCENE",
    visibility: "PUBLIC",
    aspectRatio: "16:9",
    width: 1280,
    height: 720,
    modelHint: "Flux.1 Pro / GPT-Image-1",
    isFeatured: false,
    copyCount: 112,
    tags: ["雨夜", "霓虹", "电影感", "城市街道"],
    promptZh:
      "午夜细雨后的东京深巷环境背景，湿润柏油路面倒映品红与青蓝霓虹灯牌散景，远景薄雾氤氲与暖黄色拉面馆橱窗微光形成冷暖对比，35mm 变形宽银幕电影光晕与细腻胶片颗粒，留出画面中景人物站位空间。",
    promptEn:
      "Atmospheric midnight Tokyo back-alley after rain, wet asphalt reflecting soft magenta and cyan neon signage bokeh, gentle street mist, warm amber window glow contrasting cool blue shadows, 35mm anamorphic cinematic lens flare, subtle film grain, open midground space designed for subject placement.",
    negativePrompt:
      "crowded pedestrians, garish oversaturated colors, distorted gibberish big text, daytime sky",
    notes: "16:9 电影感环境参考，适合机能风或冷峻街拍合成。",
    palette: ["#070912", "#14132b", "#ec4899", "#06b6d4"],
    motif: "scene-neon",
  },
  {
    code: "10",
    title: "极简清水混凝土美术馆",
    englishLabel: "SCENE 10 // BRUTALIST GALLERY",
    subtitleLabel: "SCENE REFERENCE · ARCHITECTURAL LIGHT",
    category: "SCENE",
    visibility: "PUBLIC",
    aspectRatio: "4:3",
    width: 1200,
    height: 900,
    modelHint: "Gemini 2.5 Flash Image / Flux.1 Pro",
    isFeatured: false,
    copyCount: 78,
    tags: ["建筑感", "美术馆", "清水混凝土", "光影"],
    promptZh:
      "安藤忠雄风格极简清水混凝土美术馆室内空间，高挑几何天窗投射出锐利斜向日光光束，温润石材地面与冷灰混凝土墙面形成克制材质对比，画面构图留白充足，中画幅建筑摄影质感，纯净无杂物。",
    promptEn:
      "Minimalist Tadao Ando inspired architectural concrete gallery interior, dramatic diagonal shafts of natural sunlight slicing from a high geometric skylight across raw smooth concrete walls and honed limestone floor, serene negative space, clean medium-format architectural photography.",
    negativePrompt:
      "tourists, clutter, paintings on walls, harsh artificial fluorescent lights, crooked verticals",
    notes: "极简高级背景，与法式风衣或新中式造型绝配。",
    palette: ["#121316", "#23252a", "#e2e8f0", "#94a3b8"],
    motif: "scene-concrete",
  },
  {
    code: "11",
    title: "黄金时刻天台复古穿搭大片",
    englishLabel: "FULL LOOK 11 // GOLDEN ROOFTOP",
    subtitleLabel: "COMPLETE PROMPT · 35MM FILM",
    category: "FULL",
    visibility: "PUBLIC",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Gemini 2.5 Flash Image / Midjourney v6.1",
    isFeatured: true,
    copyCount: 243,
    tags: ["完整提示词", "黄金时刻", "胶片感", "天台"],
    promptZh:
      "完整时尚大片：日落黄金时刻的城市老建筑天台，清冷感亚裔女性模特身穿沙米色长款廓形风衣与黑色针织内搭，靠在水泥女儿墙边微微侧身回眸，暖金色夕阳逆光勾勒发丝与风衣边缘，远景城市天际线柔和虚化，Kodak Portra 400 中画幅胶片色彩与细腻颗粒，高级杂志封面质感。",
    promptEn:
      "Editorial fashion campaign photograph at golden hour on an urban rooftop terrace, serene East Asian female model wearing an oversized sand-beige trench coat over a black knit top, leaning lightly against a weathered concrete parapet and glancing back toward camera, warm sunset backlight illuminating hair rim and coat edges, soft city skyline bokeh, Kodak Portra 400 medium-format color science, subtle organic grain.",
    negativePrompt:
      "HDR oversaturation, artificial studio flash, plastic skin, awkward hands, text watermark, lowres",
    notes: "开箱即用的一站式完整提示词，可直接复制到任意主流模型生图。",
    palette: ["#17100c", "#321f14", "#f97316", "#fbbf24"],
    motif: "full-rooftop",
  },
  {
    code: "12",
    title: "私人高定暗房实验配方",
    englishLabel: "PRIVATE LAB 12 // DARKROOM RECIPE",
    subtitleLabel: "COMPLETE PROMPT · PRIVATE ONLY",
    category: "FULL",
    visibility: "PRIVATE",
    aspectRatio: "3:4",
    width: 900,
    height: 1200,
    modelHint: "Gemini 2.5 Pro / Flux.1 Dev LoRA",
    isFeatured: false,
    copyCount: 19,
    tags: ["私有配方", "暗房", "实验视觉", "低饱和"],
    promptZh:
      "私人高定暗房实验人像配方：低饱和度银盐黑白微调青铜暗部，极近距中景人像结合玻璃棱镜折射光斑，模特身着解构主义黑色羊毛立领外套，焦点精准锁定眼部高光，四周自然暗角与细腻银盐颗粒，仅限个人私有参考留档。",
    promptEn:
      "Private haute-couture darkroom experimental portrait recipe: low-saturation silver-gelatin monochrome with subtle warm bronze shadow split-toning, intimate mid-close portrait through an optical glass prism refraction, deconstructed black wool high-collar coat, tack-sharp eye catchlight, natural optical vignette, fine analog silver grain.",
    negativePrompt:
      "digital noise, oversaturated color cast, cartoon style, blurry eyes, watermark",
    notes: "私有卡片示例：仅创建者本人与管理员可见，访客和普通成员均无法访问此卡片及其媒体资源。",
    palette: ["#0c0a0d", "#22171d", "#f43f5e", "#a855f7"],
    motif: "full-darkroom",
  },
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildMotifSvg(t: DemoTemplate): string {
  const { width: w, height: h, palette } = t;
  const [bg1, bg2, acc1, acc2] = palette;
  const cx = Math.round(w / 2);
  const cy = Math.round(h * 0.47);

  let artwork = "";
  switch (t.motif) {
    case "pose-turn":
      artwork = `
        <circle cx="${cx + 80}" cy="${cy - 130}" r="210" fill="${acc1}" opacity="0.22" filter="url(#blur)" />
        <ellipse cx="${cx}" cy="${cy + 270}" rx="200" ry="32" fill="#000" opacity="0.45" />
        <path d="M${cx - 12} ${cy - 190} C${cx + 42} ${cy - 190}, ${cx + 55} ${cy - 110}, ${cx + 12} ${cy - 98} C${cx - 32} ${cy - 86}, ${cx - 48} ${cy - 165}, ${cx - 12} ${cy - 190} Z" fill="url(#sil)" />
        <path d="M${cx - 62} ${cy - 78} C${cx - 10} ${cy - 96}, ${cx + 66} ${cy - 82}, ${cx + 88} ${cy - 20} L${cx + 115} ${cy + 150} L${cx + 56} ${cy + 265} L${cx + 12} ${cy + 265} L${cx + 30} ${cy + 110} L${cx - 28} ${cy + 110} L${cx - 62} ${cy + 265} L${cx - 108} ${cy + 265} L${cx - 88} ${cy + 95} L${cx - 106} ${cy - 18} Z" fill="url(#sil)" opacity="0.92" />
        <path d="M${cx - 160} ${cy - 40} Q${cx} ${cy - 140} ${cx + 180} ${cy - 10}" stroke="${acc2}" stroke-width="2" fill="none" stroke-dasharray="6 8" opacity="0.65" />
      `;
      break;
    case "pose-sit":
      artwork = `
        <rect x="${cx - 110}" y="${cy + 115}" width="220" height="14" rx="4" fill="${acc1}" opacity="0.55" />
        <line x1="${cx - 75}" y1="${cy + 129}" x2="${cx - 90}" y2="${cy + 265}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="6" />
        <line x1="${cx + 75}" y1="${cy + 129}" x2="${cx + 90}" y2="${cy + 265}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="6" />
        <circle cx="${cx - 18}" cy="${cy - 160}" r="48" fill="url(#sil)" />
        <path d="M${cx - 75} ${cy - 88} Q${cx + 15} ${cy - 115} ${cx + 68} ${cy - 45} L${cx + 110} ${cy + 115} L${cx + 22} ${cy + 115} L${cx - 48} ${cy + 258} L${cx - 95} ${cy + 258} L${cx - 56} ${cy + 95} L${cx - 98} ${cy + 20} Z" fill="url(#sil)" opacity="0.92" />
        <line x1="${cx + 145}" y1="${cy - 220}" x2="${cx + 145}" y2="${cy + 260}" stroke="${acc1}" stroke-width="2" opacity="0.7" />
      `;
      break;
    case "pose-runway":
      artwork = `
        <polygon points="${cx},${cy - 320} ${cx - 240},${cy + 300} ${cx + 240},${cy + 300}" fill="url(#beam)" opacity="0.25" />
        <circle cx="${cx}" cy="${cy - 190}" r="44" fill="url(#sil)" />
        <path d="M${cx - 64} ${cy - 120} L${cx + 64} ${cy - 120} L${cx + 124} ${cy - 10} L${cx + 62} ${cy + 28} L${cx + 112} ${cy + 265} L${cx - 112} ${cy + 265} L${cx - 60} ${cy + 20} L${cx - 108} ${cy - 20} Z" fill="url(#sil)" opacity="0.94" />
      `;
      break;
    case "outfit-trench":
      artwork = `
        <path d="M${cx - 115} ${cy - 175} L${cx - 35} ${cy - 210} L${cx} ${cy - 165} L${cx + 35} ${cy - 210} L${cx + 115} ${cy - 175} L${cx + 175} ${cy + 18} L${cx + 120} ${cy + 36} L${cx + 142} ${cy + 255} L${cx - 142} ${cy + 255} L${cx - 120} ${cy + 36} L${cx - 175} ${cy + 18} Z" fill="url(#sil)" stroke="${acc1}" stroke-opacity="0.45" stroke-width="2" />
        <line x1="${cx}" y1="${cy - 165}" x2="${cx}" y2="${cy + 255}" stroke="${bg1}" stroke-width="3" opacity="0.65" />
        <rect x="${cx - 118}" y="${cy + 24}" width="236" height="22" rx="4" fill="${acc1}" opacity="0.72" />
        <circle cx="${cx - 28}" cy="${cy - 55}" r="7" fill="${acc2}" />
        <circle cx="${cx + 28}" cy="${cy - 55}" r="7" fill="${acc2}" />
        <circle cx="${cx - 28}" cy="${cy - 12}" r="7" fill="${acc2}" />
        <circle cx="${cx + 28}" cy="${cy - 12}" r="7" fill="${acc2}" />
      `;
      break;
    case "outfit-tech":
      artwork = `
        <path d="M${cx - 120} ${cy - 170} L${cx - 42} ${cy - 220} L${cx + 42} ${cy - 220} L${cx + 120} ${cy - 170} L${cx + 188} ${cy + 20} L${cx + 132} ${cy + 42} L${cx + 118} ${cy + 210} L${cx - 118} ${cy + 210} L${cx - 132} ${cy + 42} L${cx - 188} ${cy + 20} Z" fill="url(#sil)" stroke="${acc1}" stroke-width="2.5" stroke-opacity="0.7" />
        <path d="M${cx - 42} ${cy - 220} L${cx + 28} ${cy + 210}" stroke="${acc2}" stroke-width="3" opacity="0.85" />
        <rect x="${cx - 92}" y="${cy - 45}" width="62" height="78" rx="6" fill="none" stroke="${acc2}" stroke-width="2" opacity="0.75" />
        <rect x="${cx + 30}" y="${cy - 15}" width="62" height="88" rx="6" fill="none" stroke="${acc1}" stroke-width="2" opacity="0.75" />
      `;
      break;
    case "outfit-silk":
      artwork = `
        <path d="M${cx - 32} ${cy - 218} L${cx + 32} ${cy - 218} L${cx + 96} ${cy - 155} C${cx + 128} ${cy - 20}, ${cx + 145} ${cy + 140}, ${cx + 165} ${cy + 265} L${cx - 165} ${cy + 265} C${cx - 145} ${cy + 140}, ${cx - 128} ${cy - 20}, ${cx - 96} ${cy - 155} Z" fill="url(#sil)" stroke="${acc1}" stroke-opacity="0.5" stroke-width="2" />
        <path d="M${cx} ${cy - 210} Q${cx + 55} ${cy - 145} ${cx + 88} ${cy - 90}" stroke="${acc2}" stroke-width="3" fill="none" opacity="0.85" />
        <circle cx="${cx + 36}" cy="${cy - 162}" r="5" fill="${acc2}" />
        <circle cx="${cx + 58}" cy="${cy - 134}" r="5" fill="${acc2}" />
        <circle cx="${cx + 76}" cy="${cy - 104}" r="5" fill="${acc2}" />
      `;
      break;
    case "subject-editorial":
      artwork = `
        <circle cx="${cx}" cy="${cy - 30}" r="180" fill="none" stroke="${acc1}" stroke-width="1.5" stroke-opacity="0.45" />
        <circle cx="${cx}" cy="${cy - 30}" r="228" fill="none" stroke="${acc2}" stroke-width="1" stroke-dasharray="4 8" stroke-opacity="0.35" />
        <ellipse cx="${cx}" cy="${cy - 45}" rx="105" ry="138" fill="url(#sil)" />
        <path d="M${cx - 165} ${cy + 265} C${cx - 150} ${cy + 135}, ${cx - 88} ${cy + 98}, ${cx} ${cy + 98} C${cx + 88} ${cy + 98}, ${cx + 150} ${cy + 135}, ${cx + 165} ${cy + 265} Z" fill="url(#sil)" opacity="0.9" />
      `;
      break;
    case "subject-silver":
      artwork = `
        <polygon points="${cx},${cy - 230} ${cx + 195},${cy - 30} ${cx},${cy + 170} ${cx - 195},${cy - 30}" fill="none" stroke="${acc2}" stroke-width="2" opacity="0.55" />
        <ellipse cx="${cx}" cy="${cy - 42}" rx="98" ry="130" fill="url(#sil)" />
        <path d="M${cx - 115} ${cy - 92} Q${cx} ${cy - 210} ${cx + 115} ${cy - 92}" stroke="#ffffff" stroke-width="8" fill="none" stroke-linecap="round" opacity="0.65" />
        <path d="M${cx - 152} ${cy + 255} C${cx - 138} ${cy + 130}, ${cx - 78} ${cy + 98}, ${cx} ${cy + 98} C${cx + 78} ${cy + 98}, ${cx + 138} ${cy + 130}, ${cx + 152} ${cy + 255} Z" fill="url(#sil)" opacity="0.88" />
      `;
      break;
    case "scene-neon":
      artwork = `
        <rect x="${Math.round(w * 0.1)}" y="${Math.round(h * 0.16)}" width="120" height="240" rx="8" fill="none" stroke="${acc1}" stroke-width="3" opacity="0.75" />
        <rect x="${Math.round(w * 0.76)}" y="${Math.round(h * 0.12)}" width="140" height="280" rx="8" fill="none" stroke="${acc2}" stroke-width="3" opacity="0.75" />
        <line x1="0" y1="${Math.round(h * 0.68)}" x2="${w}" y2="${Math.round(h * 0.68)}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" />
        <ellipse cx="${Math.round(w * 0.28)}" cy="${Math.round(h * 0.8)}" rx="180" ry="26" fill="${acc1}" opacity="0.32" filter="url(#blur)" />
        <ellipse cx="${Math.round(w * 0.72)}" cy="${Math.round(h * 0.82)}" rx="220" ry="30" fill="${acc2}" opacity="0.32" filter="url(#blur)" />
        <line x1="${Math.round(w * 0.5)}" y1="${Math.round(h * 0.68)}" x2="${Math.round(w * 0.2)}" y2="${h}" stroke="${acc1}" stroke-opacity="0.35" stroke-width="2" />
        <line x1="${Math.round(w * 0.5)}" y1="${Math.round(h * 0.68)}" x2="${Math.round(w * 0.8)}" y2="${h}" stroke="${acc2}" stroke-opacity="0.35" stroke-width="2" />
      `;
      break;
    case "scene-concrete":
      artwork = `
        <rect x="${Math.round(w * 0.12)}" y="${Math.round(h * 0.14)}" width="${Math.round(w * 0.76)}" height="${Math.round(h * 0.62)}" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="2" />
        <polygon points="${Math.round(w * 0.26)},${Math.round(h * 0.14)} ${Math.round(w * 0.48)},${Math.round(h * 0.14)} ${Math.round(w * 0.76)},${Math.round(h * 0.76)} ${Math.round(w * 0.44)},${Math.round(h * 0.76)}" fill="#ffffff" opacity="0.14" />
        <line x1="${Math.round(w * 0.12)}" y1="${Math.round(h * 0.56)}" x2="${Math.round(w * 0.88)}" y2="${Math.round(h * 0.56)}" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.5" />
      `;
      break;
    case "full-rooftop":
      artwork = `
        <circle cx="${cx + 120}" cy="${cy - 170}" r="145" fill="${acc2}" opacity="0.34" filter="url(#blur)" />
        <circle cx="${cx + 120}" cy="${cy - 170}" r="74" fill="${acc2}" opacity="0.72" />
        <rect x="64" y="${cy + 140}" width="${w - 128}" height="140" fill="#000000" opacity="0.36" />
        <circle cx="${cx - 50}" cy="${cy - 100}" r="48" fill="url(#sil)" />
        <path d="M${cx - 128} ${cy - 30} L${cx + 26} ${cy - 30} L${cx + 68} ${cy + 260} L${cx - 155} ${cy + 260} Z" fill="url(#sil)" opacity="0.92" />
      `;
      break;
    case "full-darkroom":
      artwork = `
        <polygon points="${cx - 190},${cy + 170} ${cx},${cy - 210} ${cx + 190},${cy + 170}" fill="none" stroke="${acc1}" stroke-width="2.5" opacity="0.65" />
        <polygon points="${cx - 130},${cy + 140} ${cx + 28},${cy - 160} ${cx + 170},${cy + 140}" fill="url(#sil)" opacity="0.55" />
        <circle cx="${cx}" cy="${cy - 15}" r="76" fill="none" stroke="${acc2}" stroke-width="2" opacity="0.8" />
        <circle cx="${cx}" cy="${cy - 15}" r="18" fill="${acc1}" opacity="0.9" />
      `;
      break;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bg1}" />
      <stop offset="100%" stop-color="${bg2}" />
    </linearGradient>
    <radialGradient id="glow1" cx="78%" cy="22%" r="58%">
      <stop offset="0%" stop-color="${acc1}" stop-opacity="0.38" />
      <stop offset="100%" stop-color="${acc1}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow2" cx="20%" cy="80%" r="52%">
      <stop offset="0%" stop-color="${acc2}" stop-opacity="0.28" />
      <stop offset="100%" stop-color="${acc2}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="sil" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f8fafc" stop-opacity="0.26" />
      <stop offset="50%" stop-color="${acc1}" stop-opacity="0.38" />
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0.72" />
    </linearGradient>
    <linearGradient id="beam" x1="50%" y1="0%" x2="50%" y2="100%">
      <stop offset="0%" stop-color="${acc1}" stop-opacity="0.75" />
      <stop offset="100%" stop-color="${acc1}" stop-opacity="0" />
    </linearGradient>
    <filter id="blur" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="36" />
    </filter>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#ffffff" stroke-opacity="0.045" stroke-width="1"/>
    </pattern>
  </defs>

  <rect width="${w}" height="${h}" fill="url(#bg)" />
  <rect width="${w}" height="${h}" fill="url(#glow1)" />
  <rect width="${w}" height="${h}" fill="url(#glow2)" />
  <rect width="${w}" height="${h}" fill="url(#grid)" />

  <!-- Architectural frame -->
  <rect x="34" y="34" width="${w - 68}" height="${h - 68}" rx="18" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.5" />

  <!-- Top metadata bar -->
  <text x="64" y="82" fill="#ffffff" fill-opacity="0.88" font-family="ui-sans-serif, system-ui, -apple-system, Helvetica, Arial, sans-serif" font-size="20" font-weight="700" letter-spacing="4">REFBOX STUDIO</text>
  <text x="${w - 64}" y="82" text-anchor="end" fill="${acc2}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" font-weight="600" letter-spacing="2">ARCHIVE #${t.code}</text>

  <!-- Centerpiece editorial illustration -->
  ${artwork}

  <!-- Bottom typography panel -->
  <line x1="64" y1="${h - 148}" x2="${w - 64}" y2="${h - 148}" stroke="#ffffff" stroke-opacity="0.14" stroke-width="1" />
  <text x="64" y="${h - 108}" fill="#ffffff" fill-opacity="0.94" font-family="ui-sans-serif, system-ui, -apple-system, Helvetica, Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="2.5">${escapeXml(t.englishLabel)}</text>
  <text x="64" y="${h - 72}" fill="#cbd5e1" fill-opacity="0.72" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16" letter-spacing="2">${escapeXml(t.subtitleLabel)}</text>
  <rect x="${w - 166}" y="${h - 104}" width="102" height="34" rx="17" fill="${acc1}" fill-opacity="0.22" stroke="${acc1}" stroke-opacity="0.7" stroke-width="1.2" />
  <text x="${w - 115}" y="${h - 82}" text-anchor="middle" fill="#ffffff" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15" font-weight="600">${escapeXml(t.aspectRatio)}</text>
</svg>`;
}

export async function seedDemoPrompts(authorId: string): Promise<number> {
  ensureDataDirs();
  const db = getDb();
  const demoUploadsDir = path.join(getUploadsDir(), "demo");
  const demoThumbsDir = path.join(getThumbsDir(), "demo");
  fs.mkdirSync(demoUploadsDir, { recursive: true });
  fs.mkdirSync(demoThumbsDir, { recursive: true });

  let createdCount = 0;
  const baseTime = Date.now() - DEMO_TEMPLATES.length * 60_000;

  for (let i = 0; i < DEMO_TEMPLATES.length; i++) {
    const tpl = DEMO_TEMPLATES[i];
    const ts = baseTime + i * 60_000;
    const seedAssetPath = path.join(
      process.cwd(),
      "assets",
      "demo-seed",
      `${tpl.code}.webp`
    );

    const mediaId = generateId();
    const origRelPath = `demo/${tpl.code}-${mediaId.slice(0, 8)}.webp`;
    const thumbRelPath = `demo/${tpl.code}-${mediaId.slice(0, 8)}-thumb.webp`;
    const origAbsPath = path.join(getUploadsDir(), origRelPath);
    const thumbAbsPath = path.join(getThumbsDir(), thumbRelPath);

    let origBuffer: Buffer;
    let width = tpl.width;
    let height = tpl.height;

    if (fs.existsSync(seedAssetPath)) {
      origBuffer = fs.readFileSync(seedAssetPath);
      const meta = await sharp(origBuffer).metadata();
      width = meta.width ?? tpl.width;
      height = meta.height ?? tpl.height;
    } else {
      const svgBuffer = Buffer.from(buildMotifSvg(tpl), "utf8");
      origBuffer = await sharp(svgBuffer)
        .webp({ quality: 88 })
        .toBuffer();
    }
    fs.writeFileSync(origAbsPath, origBuffer);

    await sharp(origBuffer)
      .rotate()
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(thumbAbsPath);

    db.insert(mediaAssets)
      .values({
        id: mediaId,
        storageSourceId: "local",
        remotePath: origRelPath,
        thumbPath: thumbRelPath,
        mimeType: "image/webp",
        sizeBytes: origBuffer.length,
        width,
        height,
        sha256: sha256Hex(origBuffer),
        visibility: tpl.visibility,
        ownerId: authorId,
        createdAt: ts,
      })
      .run();

    const promptId = generateId();
    db.insert(prompts)
      .values({
        id: promptId,
        title: tpl.title,
        category: tpl.category,
        visibility: tpl.visibility,
        promptZh: tpl.promptZh,
        promptEn: tpl.promptEn,
        negativePrompt: tpl.negativePrompt,
        notes: tpl.notes,
        modelHint: tpl.modelHint,
        aspectRatio: tpl.aspectRatio,
        coverMediaId: mediaId,
        extraMediaIds: "[]",
        sourceType: "MANUAL",
        sourceMeta: JSON.stringify({ demoSeed: true, code: tpl.code }),
        authorId,
        isFeatured: tpl.isFeatured,
        copyCount: tpl.copyCount,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();

    setPromptTags(promptId, tpl.tags);
    createdCount++;
  }

  return createdCount;
}
