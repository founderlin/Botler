# Botler · 三款个人智能助手标识

[打开本地对比页](index.html)　·　[三款并排预览](preview.png)

Botler 是你的个人参谋长。三款造型分别抓住它主动帮忙的一个瞬间。眼睛都用两枚带高光的黑色短椭圆，头部稍微偏向一侧。头像缩小时，靠礼帽、双角和鬃毛就能认出角色。

| 方案 | 性格与动作 | 形象主色 | 文件 |
| --- | --- | --- | --- |
| A · 管家帽 | 抬帽致意。蓝色绒球从帽檐下探出头，像是已经准备好了今天的简报。 | 蓝 `#4287FF`、墨黑 `#232334` | [毛绒](plush/botler-hat.png) · [头像](avatar/botler-hat.png) |
| B · 牛头 | 侧耳倾听。两耳一高一低，给人耐心、可靠的感觉，适合会议助手。 | 金黄 `#FFCA39`、杏仁 `#FFE4AD` | [毛绒](plush/botler-bull.png) · [头像](avatar/botler-bull.png) |
| C · 马头 | 迎风回望。向后扬的鬃毛与转向你的视线，让人联想到先行一步、回来报信。 | 柿橙 `#FF843B`、栗棕 `#512922` | [毛绒](plush/botler-horse.png) · [头像](avatar/botler-horse.png) |

## 怎么使用

- **应用内形象**　管家帽、牛头和马头均以 `plush/` 中的透明原图为准。启动页、工作台、设置、对话和悬浮条使用同一份 384 像素资源。
- **Dock 与 Finder**　使用 3D 绒毛形象搭配圆角方形底。Finder 和安装包默认显示管家帽，应用打开后 Dock 跟随当前选择。
- **macOS 菜单栏**　只在右上角使用 `vector/menu-*.svg` 生成的单色模板，系统控制黑白切换。
- **飞书等应用头像**　`avatar/` 中的 1024 像素 PNG 为圆形裁剪留出边距。飞书个人版采用管家帽，独立于桌面设置。
- **对比效果**　打开 [本地对比页](index.html)，切换绒毛原图、Dock 图标与深浅背景。下方显示 64、32 和 24 像素的头像效果。

## 设计参考与制作

参考 [Grok Bot](https://docs.grok.com/grok-bot/get-started)、[Meta Muse](https://ai.meta.com/muse/) 和 [Codex Dots](https://openai.com/index/introducing-dots/) 的角色化设计方向，选取简单的表情、圆润的轮廓与触感鲜明的材质。三款均为 Botler 单独设计。

毛绒原画使用内置 `image_gen` 分别生成，开启透明背景。矢量稿用独立路径绘制，简化了原画中的纤维和明暗变化。下列提示词按「共用段落 + 对应主题段落」组合，每次生成一个角色。

### 共用段落

```text
Use case: logo-brand. A single original high-end personal AI agent app avatar for Botler, the personal chief of staff. A minimalist designer mascot HEAD logo, one isolated 3D icon, centered in a square 1:1 format on a genuinely transparent background. Like an iconic tiny digital companion, exceptionally tactile, pure and reduced. A beautifully designed slightly asymmetric squishy, softly domed almost spherical head with a short, fine, velvety micro-plush surface with individual tiny fibers visible around the silhouette. Premium 3D character art with warm soft daylight from top left and softly shaded edges. Two simple widely spaced vertical glossy obsidian black capsule eyes with ONE pinpoint catchlight, a quietly delighted, curious attentive expression. Personality in the tiny tilt, proportion and pose. All shapes very simple, chunky, soft and clear at 32px, adorable yet grown up. No human, no body, no arms, no feet, no pedestal, no typography or lettering, no logo inside logo, no emoji symbols, no floating marks or sparkles, no borders, no outer rounded square, no scenery, no background, no ground or cast shadow. A single centered clean silhouette with 10% breathing space on all sides. No photorealistic animal anatomy, no cartoon outlines, no busy details.
```

### A · 管家帽

```text
The theme is the little BUTLER'S TOP HAT. An intensely cornflower-blue plump, fluffy cloud ball face peeks from underneath an unmistakably tailored midnight-black, satin-felt butler's TOP HAT with a subtly flared short round crown, curved wide oval rolled brim and slim deep cobalt blue silk hat band, jauntily tipped to one side as if tipping the hat in greeting. One tiny round gold stud on the band. A super simple miniature midnight bow-tie peeks out just below the fluffy blue chin as a sign of service. Hat is the dominant and unmistakable symbol, not a beret, no ears. The luminous blue ball and black capsules are effortlessly simple. A hint of a closed smile, no nose. Head slightly tilted, looking slightly up towards the right.
```

### B · 牛头

```text
The theme is an endearing little OX / BULL HEAD, in warm golden-butter yellow micro-plush. Round chubby sunny yellow bull head tilted a little to the left, two short smooth warm ivory horns curving firmly upwards, clearly above the silhouette and outlined by light, two little soft rounded flared ears, one perked up and the other drooped as if listening, a tiny curly forelock in yellow. Small plump horizontal pale apricot-cream muzzle with two tiny cocoa nostrils. Facing nearly front. Irresistibly kind and steady. The horns are clean, unbroken and integral to the silhouette. No nose ring. No clothes, no collar, no hat, no bow.
```

### C · 马头

```text
The theme is a jaunty small HORSE HEAD in rich persimmon-orange, warm cinnamon and caramel micro-plush, a chubby rounded toy pony, head only, charming near-front three-quarter view slightly turned toward the viewer's LEFT, both eyes fully visible. Two alert short pointed upright warm russet horse ears, a beautiful bold sculptural swooped dark cocoa brown mane, two soft locks swept to the right in the wind. Broad plump shorter cream-colored oval muzzle pushed a little to the left with two small cocoa nostrils. A small soft ivory teardrop-shaped blaze on the forehead. Very cute foal with an intelligent, curious gaze. The ears, flowing mane and muzzle form an unmistakable equine silhouette. No horns, no bridle, no hat, no collar, no neck or body.
```
