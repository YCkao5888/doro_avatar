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
| eyes | lazy（預設厚眼皮）, panic（白眼小瞳孔）, dot, blank, wide, happy, closed, sleepy（半眯厭世眼）, derp（大小眼）, spiral, heart, star, wink, x, line |
| mouth | dull（預設，懶得動的短線）, tremble（發抖張嘴）, smile, grin, open, o, flat, frown, wavy, cat, tongue |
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
- `loop`: 循環；`repeat`: 非循環時重複次數；`expression`: 播放時強制表情；`move`: 走路速度（身體半徑／秒），有寫的動作在 3D 會轉向前進的方向（車子除外，它有自己的角度）。
- 姿勢參數：`x, y, squash, tilt, turn, pitch, lean, spin, pointL, pointR, aim, armL, armR, legL, legR, tail, gill, holdL, holdR, sway`（說明見 `animation.js` 開頭）。
- `holdL` / `holdR`（0–1，預設 0）：把手貼到頭側。位置由 `core/body-shape.js` 依身形計算，任何胖瘦、手長都會貼住且不遮眼；該手拿著物品時自動忽略。
- `lean`：往面對的方向前傾（2D 傾斜、3D 前彎），走路或跑步用這個，不要用 `tilt`。
- `pointL` / `pointR`（0–1）：手伸直指向 `aim`（0 = 下、90 = 旁邊、180 = 上），眼睛也看過去；寫 `pointR` 就好，朝左時 2D 會鏡射、3D 會換手。程式用 `avatar.setFacing()` 轉向，再用 `view.pointAt(x, y)`（頁面座標）指定目標，這時角度限制在 20 到 150 度，以免手擋住臉。手上拿著傘、看板、旗時只會平舉。
- `fps`（選填）：有開省電（`maxFps`）的頁面播放這個動作時的更新率，慢動作用低一點（閒置 30、睡覺 15）；動作速度不變。
- 跳躍的 `y` 會依畫面上方剩餘空間等比縮小，角色與頭飾不會超出畫面，不必為小視窗另做動作。
- `loopRange: [a, b]`（可省略，0 <= a < b <= 1）：循環播放時，起手只播一次，之後只重複 a 到 b。兩端的姿勢要相同才不會跳動；非循環播放時忽略。
- `look: false`（選填）：播放這個動作時不看滑鼠（抱頭、睡覺、轉圈）。
- 鰓、尾巴、帽子與手持物會跟著身體自動晃動（彈簧），關鍵影格只要寫主要姿勢；`sway` 是帽子與手持物的額外擺角。

### 動作的道具

桌子、車子這類跟著動作出現和消失的東西，寫在 `character/packs/props.*.json`（列在 `character.json` 的 `packs.props`），動作用 `"prop": "id"` 引用。它不是裝備，不會存檔，也不影響穿搭；手持物會先收起。2D 與 3D 讀同一份零件。

```json
"desk": {
  "name": "小桌子", "box": [-68, 68, 60], "hands": [[-20, -30, 70], [20, -30, 70]],
  "parts": [{ "type": "shape", "path": "M -62,-21 L 62,-21 L 62,-12 L -62,-12 Z", "color": "#D9A46C", "depth": 36, "w": 60, "layer": "front" }]
}
```

單位是 px（50 = 1 單位），原點在角色腳下的地面，y 向下，`w` 是往觀眾的方向（側面的車則是車的左右）。

| 道具欄位 | 意思 |
|---|---|
| `box` | `[左, 右, 高]`，取景用；放不下時整體縮小 |
| `hands`、`hands3d` | 右手、左手的位置 `[x, y, w]`；3D 不同時才寫 `hands3d` |
| `view: "side"`、`yaw`、`twist` | 車子畫側面；3D 轉向的角度，以及身體往觀眾轉回來的角度 |
| `flat`、`tip` | 桌面用：2D 由上往下看時的壓扁比例；3D 整組往前傾的角度，讓桌面看得見。平放的零件放進 `"rot": 90` 的 `group`，兩邊共用 |
| `seat`、`roof` | 坐墊高、棚子高；棚子會自動讓開頭和帽子 |
| `crank` | 踏板 `{ at, r, apart }`：軸心、半徑、左右距離，腳會踩著它 |
| `riders` | 乘客，各有 `at`、`scale`、`seat`、`hands`、`crank`、`delay`；配色自動選和騎的人不同的 |

- 零件 `type`：`line`、`shape`、`wheel`、`crank`、`group`（`at`、`rot`，`"on": "handR"` 跟著手）、`keys`、`ink`（逐漸寫出的字）、`bar`（只有 3D）。
- 每個零件都可以寫 `layer`（`back` 身體後、`front` 身體前、`top` 手前面）、`only`（`2d` 或 `3d`）、`w`（可寫多個，各畫一份）、`outline`。`rise`、`grip` 是高度：路徑上高於它的點會跟著棚子或車把升降。
- 動作欄位：`turns: [踏板, 輪子]` 是一輪動作轉幾圈，會一直累加，不必是整數；`move` 是前進速度，要和輪子一致才不像打滑：`輪子圈數 × 2π × 輪子半徑(px) ÷ 50 ÷ duration`（有測試檢查）；`stay` 是桌寵選了之後至少做幾秒。
- 姿勢參數：`handLX`、`handLY`、`handRX`、`handRY` 是手離開 `hands` 位置的距離（px，y 向下），`handLZ`、`handRZ` 是沿桌面往觀眾的距離，`ink`（0–行數）是寫到哪裡。`prop`、`lift`、`reachL`、`reachR`、`pedal`、`roll` 由程式算，不用寫。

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
- `mesh`: 3D 基本形狀清單：`sphere / box / cylinder / cone / torus / capsule / plane / text`，以及下面的 `shape / rbox / tube / lathe / strap`，
  `args` 直接對應 Three.js geometry 的參數；`pos`、`rot`（度）、`scale`、`color`、`doubleSide`、`opacity`、`outline`（選填，描邊粗細，預設 0.034，0 為不描邊；細桿、細框用 0.014）、`outlineLift`（選填，描邊往鏡頭前移的深度，貼著身體的零件描邊斷斷續續時用；可寫 `[上半, 下半]`，負值會藏起那一側，例如頭盔邊 `[-0.14, 0.14]`）。
  `text` 型用 `text`、`size:[w,h]`、`color`、`bg`（`"none"` 為透明，疊在板子上用）、`fontSize`（單位，2D 的 px ÷ 50）。
- 圓潤的配件用這四種（路徑是 2D 的同一段 SVG，只用大寫 `M L Q C Z`、一筆畫完，單位 px，自動換算）：
  - `shape`：`path` 封閉輪廓做成圓邊厚板；`depth` 厚度、`bevel` 倒角（預設 0.05）、`puff` 表面鼓起。輪廓從中央要看得到每一段邊。
  - `rbox`：圓角厚板，`args: [寬, 高, 厚]`、`radius` 圓角；也可用 `bevel`、`puff`。
  - `tube`：沿 `path` 的圓頭繩，`radius` 粗細（葉脈、握柄、螺旋、鏡架）。
  - `lathe`：車削，`points: [[半徑, 高, 波浪權重], …]` 由上往下、可再繞回內側；`wave: [瓣數, 半徑變化, 高度變化, 圓鈍度]` 做傘緣或皇冠尖；`stripes` 隔瓣第二色；`twist` 斜紋圈數。
  - 任何零件可加 `"bend": 半徑`（繞直立圓柱彎曲，貼合臉或肚子）；貼著身體的薄零件加 `"hug": true`（或描邊往前移的深度，預設 0.3；繞一圈的零件用 0.05；可寫 `[上半, 下半]`，帽子只要下緣貼頭時用 `[0, 0.3]`），輪廓線才不會被身體吃掉。臉上的零件加 `"snap": true`，會自動貼上頭部表面並轉向（`pos` 的 z 是離表面的距離）。
- 手持物：`"orient": "upright"` 讓物品永遠保持直立（雨傘、看板），`rotate` 為傾斜角度。
- 頭部：貼著頭的物品（頭盔、寬帽）加 `"fit": "head"`，高度也跟著頭型縮放；立在頭頂的（派對帽）不用加，改寫 `"rim": 帽緣半徑`：帽緣會自動降到碰得到頭的高度，頭再尖再圓都不留縫；圖形的 y＝0 就是帽緣貼頭的高度。
- 高的手持物（傘、看板、旗）要跟著身高變長：3D 零件加 `"rise": true`（整件上移），桿子用 `"rise": "stretch"`（圓柱變長）；2D 用 `{{rise}}`（px）上移或加長。身高 1 以下為 0。
- 背帶用 `{ "type": "strap", "points": [[x, y], …], "width": 0.13, "color": … }`：座標從身體中心算起，自動貼在身體正面。
- `{{xxx}}` 會被替換為配色（primary、outline…）或 `params` 的值，參數會自動出現在工作室。文字參數可加 `"maxLength": 字數` 限制輸入（只限制輸入欄，程式給的長文字仍會縮排）。
- 板子上的字：2D 的 `<text>` 加 `data-fit="寬 高"`（px，底板內可用的範圍），3D 的範圍就是 `text` 的 `size`。放不下時先縮小，換成兩行能較大就分兩行；兩邊用同一套規則。

各掛點原點：

| slot | 2D 原點 | 3D 原點 |
|---|---|---|
| head | 頭頂 | 頭頂（依胖瘦縮放） |
| face | 兩眼中線 | 臉部表面 |
| neck | 脖子中央 | 身體中軸（依該高度的身體半徑縮放，半徑 1 ＝ 貼合身體） |
| back | 身體中心（畫在身體後） | 背部表面 |
| handR/L | 手的末端 | 手的末端 |
| mouth | 嘴巴下緣，圖形往下畫 | 同左，貼著臉部表面 |

**建議**：新裝備做成新的 pack 檔（例如 `equipment.winter.json`），再加進 `character.json` 的 `packs.equipment` 陣列。

## 新增食物

食物是 `slots: ["mouth"]` 的裝備，多一個 `food` 欄位，放在 `character/packs/equipment.food.json`。加進去就會出現在桌寵的「餵食」選單與互動頁：

```json
"cookie": { "name": "餅乾", "slots": ["mouth"], "food": { "love": false, "say": ["脆脆的"] }, "svg": "…", "mesh": [] }
```

- `love: true` 是牠的最愛，吃完反應更大；`say` 是吃完隨機說的話，至少一句。
- `svg` 約 40×30 px，也會單獨顯示在桌面上；`mesh` 要另外畫，z 約 0.1–0.4 才會在臉的前面。
- 吃的過程由 `PetBrain.eat(id)` 控制，食物會一口口變小（`itemParams.mouth.left`，1 到 0），不會存進使用者的造型。

玩具寫法相同，欄位改用 `toy: { "say": ["…"] }`，放在 `character/packs/equipment.toys.json`。桌寵的「丟球」用第一個玩具；圖形要是圓的，圓心在 `0,13`、半徑 12 px，才會和滾動的計算一致。

## 新增角色

1. 複製 `character/doro/` 成 `character/<新id>/`，修改 `character.json`（id、name、palette、body、behavior）。
2. 可共用 `character/packs/`，或指向自己的 pack。
3. 用 `?character=/character/<新id>/character.json` 開啟 studio / kiosk。

**權利**：依這裡的 JSON 結構獨立創作的原創角色包，著作權屬於創作者。複製預設角色當範本只限自己在本機使用；對外公開前，要把預設的造型、配色組合、動作、裝備圖形、圖像與台詞全部換成自己的，也不要附上 `character/packs/` 的檔案。角色包不得侵害第三方的著作權或商標。完整條款見 [LICENSE](../LICENSE)。

身體輪廓、手腳、鰓、尾巴的形狀集中在 `packages/core/body-shape.js`（`PROFILE` 表），2D 與 3D 共用，改一次兩邊同步。要做完全不同體型的角色，有兩條路：
- 在 renderer 加新的 body type（`character.json` 加 `"bodyType"`，在兩個 renderer 依此分支）。
- 3D 改用美術建模的 glTF（`.glb`）：保留 Avatar/Animator/動作資料，寫一個 `GltfRenderer` 把姿勢參數對應到骨架骨頭即可，app 層不用改。

## 外觀特徵與配色

`character.json` 的 `features`（可在工作室勾選）：`gills` 鰓、`tail` 尾巴、`backSpikes` 背鰭、`backMark` 後腦三顆柔邊圓斑（這兩個只在 3D 背面，預設關；圓斑用 `spot` 色）、`outline` 描邊、`mud` 泥巴鞋（預設關，光腳）、`spots` 斑點、`tooth` 一顆歪牙、`nostrils` 鼻孔、`shine` 高光線。

`palette`：`primary` 主色、`secondary` 肚子、`accent` 鰓、`outline`、`cheek`、`eye`、`spike` 背鰭、`mud` 泥巴鞋、`spot` 斑點。陰影與高光由主色自動推算（`packages/core/color.js`），不用另外設定。

`themes`：內建配色組，例如 `"milk": { "name": "牛奶白", "palette": { ... } }`，會變成工作室「配色」上方的按鈕；`palette` 仍是預設配色。

設計原則（醜萌）：剪影要有辨識度（兩端下垂的寬頭、短身體），五官少而冷靜（厚眼皮、短嘴、一顆小歪牙），平常懶洋洋、只有慌張時才睜大眼，細節能省就省。3D 材質與燈光集中在 `three-renderer.js` 開頭的 `LOOK`。

## 個性（桌寵／平台寵物行為）

`character.json` 的 `behavior`：
- `idleActions`: 閒置時隨機挑選（`weight` 權重、`say` 台詞、`walkMs` 走路時間、`forMs` 做多久，用在打字這類會持續的動作）
- `rides`: 要走動時改成騎車：`chance` 機率、`forMs` 騎多久、`actions` 可選的車與權重。動作要有 `move`
- `pokeReactions`: 被點擊時的反應
- `sleepAfterMs`: 多久沒互動會睡著
- `lines`: 隨機台詞
- `strokeLines`: 被摸頭時說的話

程式要帶著牠移動時用 `PetBrain` 的 `go(方向)`、`arrive()`；摸頭用 `StrokeSensor` 判斷、`stroke()` 反應；`occupy(動作, 毫秒)` 讓牠忙一陣子，任何互動都會中斷。`hobbies: false` 關掉自己打字、寫字與騎車（嵌入寵物是 `data-hobbies="false"`）。例子見 `apps/desktop-pet/pet.js` 與 `index.html`。

## 看板劇本

`apps/kiosk/script.json`：`attract`（待機循環）與 `topics`（按鈕）。每一步可用：
`expression`, `equip`, `itemParams`, `action`, `say`, `sayMs`, `wait`。可用 `?script=` 指定其他劇本，一台看板一份。

## 省電與畫面範圍（AvatarView 選項）

```js
const view = await AvatarView.create(el, { mode: '3d', maxFps: 60, pixelRatioCap: 1.5, bleed: { top: 0.5, side: 0.2 } });
view.setPaused(true); // 手動停止更新，false 恢復
```

- `maxFps`：更新率上限；動作可用 `fps` 再降低，頁面隱藏時停止。不設則每次螢幕更新都畫。
- `pixelRatioCap`：3D 畫素比上限（預設 2）。
- `shadowColor`：地面影子顏色。預設帶膚色，適合淺色頁面；深色頁面或背景不明的桌面用 `'#05070A'`（近黑，深淺底都不會像發光）。執行中可用 `view.setShadowColor('#05070A')` 切換，傳 `null` 恢復預設。
- `followPointer: true`：看向頁面裡的滑鼠（觸控不理會）。桌寵等自己取得座標的程式改用 `view.lookAt(clientX, clientY)`：頁面座標，可以在視窗外，可以每 100～200 毫秒呼叫一次；停住 0.4 秒後才慢慢看過去，3 秒沒動就轉回。`view.lookAt(null)` 表示沒有目標。
- `physics: false`：關閉彈簧與視線，畫面只由時間決定，供截圖比對。
- `bleed`：3D 畫布可超出容器多少（容器高、寬的比例），跳躍與高帽子才不會被切；角色大小不變。工作室的可轉動視角不適用。拿傘、看板、旗時 2D 與 3D 也會用到這塊空間，角色最多縮到原本的 75%，取景會先算過所有動作裡手持物擺到的位置，3D 不夠寬時鏡頭稍微往手持物那側移；再放不下就讓手持物略微出界；容器外沒有空間的頁面加 `hold: false`，手持物整件留在容器內。

## 離線使用 three.js

專案已附 three.js 0.170.0（`packages/vendor/three/`，MIT）。桌寵與 VS Code 擴充已使用它；其他網頁要離線時，把 HTML 的 import map 改指向 `/packages/vendor/three/three.module.min.js` 與 `/packages/vendor/three/addons/`。

## 存檔格式

- `snapshot.json`：使用者客製（身形、配色、裝備、表情），`Avatar.snapshot()` / `applySnapshot()`。
- 改版時若更動預設造型，把舊預設放進 `character.json` 的 `legacyDefaults`（鍵為存檔的 `version`；沒有版本的舊存檔用 `unversioned`）。讀檔時仍等於舊預設的欄位會改用新預設，使用者改過的值保留。配色組改色時寫在同一處的 `themes`（例如 `"themes": { "sky": { "accent": "舊色" } }`，曾換過多次可寫成陣列），先判斷存檔原本是哪一組，再換成該組的新色。
- `character.json`：完整角色定義；工作室的「匯出完整 character.json」會把客製結果寫進 defaults。
