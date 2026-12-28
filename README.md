# Avatar — 可擴充的虛擬角色專案

原創角色 **嘟嚕 Doro**（泥沼蠑螈）：醜萌路線——梨形麻糬身體、離很遠的小豆眼、超寬嘴配一顆歪牙、剛泡完泥巴的「泥巴襪」、羽毛狀粉紅外鰓。困惑時會抱頭，可以戴化石頭盔、拿木棒。
同一份角色資料同時驅動 **2D（SVG）** 與 **3D（Three.js）**，可用在：

| 用途 | 位置 | 說明 |
|---|---|---|
| 角色圖鑑 | `apps/gallery/` | 一次看全部表情（`?show=actions` 看動作、`?show=equipment` 看裝備） |
| 角色工作室 | `apps/studio/` | 調整大小、身高、胖瘦、五官、配色、表情、動作、裝備；匯出設定 |
| 互動看板 | `apps/kiosk/` | 全螢幕介紹看板，劇本寫在 `script.json` |
| 平台寵物 | `apps/embed/` | 一行 `<script>` 嵌入任何網站，有 JS API |
| 電腦桌寵 | `apps/desktop-pet/` | Electron 透明視窗，會走動、睡覺、可拖曳、右鍵選單 |

> 設計靈感來自喜歡的兩棲／地面系角色，但造型是原創的，不使用任何既有角色的名稱或美術，方便公開使用。

## 快速開始

不需要安裝任何東西（只要 Windows PowerShell）：

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
# 打開 http://localhost:5173/
```

3D 從 CDN 載入 three.js，需要網路（離線可改為本機檔，見 `docs/EXTENDING.md`）。

### 桌寵（需要 Node.js）

```powershell
winget install OpenJS.NodeJS.LTS    # 第一次
cd apps/desktop-pet
npm install
npm start
```

右鍵點角色或系統匣圖示：表情、動作、裝備、2D/3D、大小、是否走動、匯入客製設定。
在工作室「匯出客製設定 snapshot.json」後，可從桌寵選單匯入。

## 專案結構

```
character/
  doro/character.json        角色本體：資料、配色、身形、預設、個性（behavior）
  packs/*.json               表情、動作、裝備包（可多個疊加）
  schema/character.schema.json
packages/
  core/                      與畫面無關的核心
    character.js             載入／預設值／驗證
    avatar.js                執行期狀態（表情、動作、裝備、說話、存檔）
    animation.js             關鍵影格 → 姿勢參數（2D/3D 共用）
    face.js                  表情五官（SVG，2D 直接用、3D 貼到身體上）
    behavior.js              寵物 AI（閒晃、睡覺、被戳反應）
    script-runner.js         看板劇本執行
  renderer-2d/svg-renderer.js
  renderer-3d/three-renderer.js
  ui/                        view（建立角色＋切換 2D/3D）、對話框、存檔
apps/                        studio / kiosk / embed / desktop-pet
docs/EXTENDING.md            擴充指南（新增表情、動作、裝備、角色）
```

## 擴充

新增表情、動作、裝備幾乎都只需要改 JSON，詳見 [docs/EXTENDING.md](docs/EXTENDING.md)。
常見需求：

- 新增裝備 → 在 `character/packs/` 新增或修改 equipment 包（同時寫 `svg` 與 `mesh`）
- 新增動作 → 在 actions 包加入關鍵影格
- 新增角色 → 複製 `character/doro/`，改資料，用 `?character=` 參數載入
- 看板內容 → 改 `apps/kiosk/script.json`
