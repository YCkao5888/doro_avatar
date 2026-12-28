# 擴充指南

核心原則：**資料驅動**。角色、表情、動作、裝備、個性、看板劇本都是 JSON；
2D 與 3D 渲染器讀同一份資料，所以新增內容通常不用改程式。

## 座標與單位

- 1 單位 = 角色身體半徑。2D 中 50px = 1 單位（`face.js` 的 `U`）。
- 原點在腳底中心。2D 的 y 向下（SVG），3D 的 y 向上、+z 朝向觀眾。

## 新增表情

在 `character/packs/expressions.*.json` 加入：

```json
"shy": { "name": "害羞", "eyes": "happy", "mouth": "cat", "blush": true, "sweat": true, "effect": "heart" }
```

| 欄位 | 可用值 |
|---|---|
| eyes | dot, blank, wide, happy, closed, sleepy（半眯厭世眼）, derp（大小眼）, spiral, heart, star, wink, x, line |
| mouth | smile, grin, open, o, flat, frown, wavy, cat, tongue |
| brows | angry, sad, raised（省略＝無） |
| blush / sweat / tear | true/false |
| effect | question, exclaim, zzz, anger, heart, music, sparkle, idea |

要新的眼睛／嘴巴樣式：在 `packages/core/face.js` 的 `eye()` / `mouth()` 加一個 case，2D 和 3D 會同時生效。

## 新增動作

```json
"bow": {
  "name": "鞠躬", "duration": 1.2, "loop": false, "expression": "happy",
  "keys": [
    { "t": 0,   "pitch": 0,  "armL": 5,  "armR": 5 },
    { "t": 0.4, "pitch": 30, "armL": 20, "armR": 20, "squash": 0.95 },
    { "t": 1,   "pitch": 0,  "armL": 5,  "armR": 5, "squash": 1 }
  ]
}
```

- `t` 是 0–1 的進度；每個參數各自在有定義的影格之間平滑插值，不必每格都寫。
- `loop`: 循環；`repeat`: 非循環時重複次數；`expression`: 播放時強制表情；`move`: 走路速度（身體半徑／秒）。
- 姿勢參數：`x, y, squash, tilt, turn, pitch, spin, armL, armR, legL, legR, tail, gill`（說明見 `animation.js` 開頭）。

## 新增裝備

```json
"cap": {
  "name": "棒球帽", "slots": ["head"],
  "params": { "color": { "type": "color", "label": "帽子顏色", "default": "#3b6fd8" } },
  "svg": "<path d='M -30,6 Q -30,-30 0,-30 Q 30,-30 30,6 Z' fill='{{color}}' stroke='{{outline}}' stroke-width='3'/>",
  "mesh": [
    { "type": "sphere", "args": [0.62, 24, 12, 0, 6.2832, 0, 1.5708], "color": "{{color}}", "pos": [0, -0.12, 0] }
  ]
}
```

- `slots`: head, face, neck, back, handR, handL（手持物通常寫兩隻手）。
- `svg`: 2D 圖形，以掛點為原點、50px＝1 單位。`back` 可另加 `svgFront`（畫在身體前面，例如背帶）。
- `mesh`: 3D 基本形狀清單：`sphere / box / cylinder / cone / torus / capsule / plane / text`，
  `args` 直接對應 Three.js geometry 的參數；`pos`、`rot`（度）、`scale`、`color`、`doubleSide`、`opacity`。
  `text` 型用 `text`、`size:[w,h]`、`color`、`bg`。
- 手持物：`"orient": "upright"` 讓物品永遠保持直立（雨傘、看板），`rotate` 為傾斜角度。
- `{{xxx}}` 會被替換為配色（primary、outline…）或 `params` 的值，參數會自動出現在工作室。

各掛點原點：

| slot | 2D 原點 | 3D 原點 |
|---|---|---|
| head | 頭頂 | 頭頂（依胖瘦縮放） |
| face | 兩眼中線 | 臉部表面 |
| neck | 脖子中央 | 身體中軸（依該高度的身體半徑縮放，半徑 1 ＝ 貼合身體） |
| back | 身體中心（畫在身體後） | 背部表面 |
| handR/L | 手的末端 | 手的末端 |

**建議**：新裝備做成新的 pack 檔（例如 `equipment.winter.json`），再加進 `character.json` 的 `packs.equipment` 陣列。

## 新增角色

1. 複製 `character/doro/` 成 `character/<新id>/`，修改 `character.json`（id、name、palette、body、behavior）。
2. 可共用 `character/packs/`，或指向自己的 pack。
3. 用 `?character=/character/<新id>/character.json` 開啟 studio / kiosk。

目前的身體是參數化的「蛋形兩棲類」。要做完全不同體型的角色，有兩條路：
- 在 renderer 加新的 body type（`character.json` 加 `"bodyType"`，在兩個 renderer 依此分支）。
- 3D 改用美術建模的 glTF（`.glb`）：保留 Avatar/Animator/動作資料，寫一個 `GltfRenderer` 把姿勢參數對應到骨架骨頭即可，app 層不用改。

## 外觀特徵與配色

`character.json` 的 `features`（可在工作室勾選）：`gills` 鰓、`tail` 尾巴、`backSpikes` 背鰭（圓弧肉瘤）、`outline` 描邊、`mud` 泥巴襪、`spots` 斑點、`tooth` 一顆歪牙、`nostrils` 鼻孔、`shine` 濕亮光澤。

`palette`：`primary` 主色、`secondary` 肚子、`accent` 鰓、`outline`、`cheek`、`eye`、`spike` 背鰭、`mud` 泥巴、`spot` 斑點。陰影與高光由主色自動推算（`packages/core/color.js`），不用另外設定。

設計原則（醜萌）：剪影要有辨識度（梨形、下重上輕）、五官不要「標準」（小眼離很遠、嘴很寬、一顆歪牙），加一個記憶點（泥巴襪），細節用低對比（斑點、肚子紋）避免雜亂。

## 個性（桌寵／平台寵物行為）

`character.json` 的 `behavior`：
- `idleActions`: 閒置時隨機挑選（`weight` 權重、`say` 台詞、`walkMs` 走路時間）
- `pokeReactions`: 被點擊時的反應
- `sleepAfterMs`: 多久沒互動會睡著
- `lines`: 隨機台詞

## 看板劇本

`apps/kiosk/script.json`：`attract`（待機循環）與 `topics`（按鈕）。每一步可用：
`expression`, `equip`, `itemParams`, `action`, `say`, `sayMs`, `wait`。可用 `?script=` 指定其他劇本，一台看板一份。

## 離線使用 three.js

把 `three.module.js` 與 `examples/jsm/` 下載到 `vendor/three/`，再把各 HTML 的 import map 改指向本地路徑。

## 存檔格式

- `snapshot.json`：使用者客製（身形、配色、裝備、表情），`Avatar.snapshot()` / `applySnapshot()`。
- `character.json`：完整角色定義；工作室的「匯出完整 character.json」會把客製結果寫進 defaults。
