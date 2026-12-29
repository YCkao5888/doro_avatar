# Avatar — 可擴充的虛擬角色專案

原創角色 **嘟嚕 Doro**（泥沼蠑螈）：醜萌路線——圓滾滾的大頭、懶得理你的平眼皮、一顆小歪牙、圓指外鰓、光溜溜的小腳（泥巴鞋可選配）。困惑時會抱頭，可以戴化石頭盔、拿木棒。
同一份角色資料同時驅動 **2D（SVG）** 與 **3D（Three.js）**，可用在：

| 用途 | 位置 | 說明 |
|---|---|---|
| 角色圖鑑 | `apps/gallery/` | 一次看全部表情（`?show=actions` 看動作、`?show=equipment` 看裝備） |
| 角色工作室 | `apps/studio/` | 調整大小、身高、胖瘦、五官、配色、表情、動作、裝備；匯出設定 |
| 互動看板 | `apps/kiosk/` | 全螢幕介紹看板，劇本寫在 `script.json` |
| 平台寵物 | `apps/embed/` | 一行 `<script>` 嵌入任何網站，有 JS API |
| 電腦桌寵 | `apps/desktop-pet/` | Windows／macOS 透明視窗，會走動、睡覺、可拖曳、右鍵選單；點一下或按快捷鍵就能記事、看代辦 |
| VS Code 桌寵 | `apps/vscode-pet/` | 住在檔案總管側邊欄，出現錯誤時會抱頭，可換裝、換配色 |

> 設計靈感來自喜歡的兩棲／地面系角色，但造型是原創的，不使用任何既有角色的名稱或美術，方便公開使用。

## 快速開始

不需要安裝任何東西（只要 Windows PowerShell）：

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
# 打開 http://localhost:5173/
```

3D 從 CDN 載入 three.js，需要網路（離線可改為本機檔，見 `docs/EXTENDING.md`）。

### 桌寵（Windows／macOS／VS Code）

安裝、開發、打包與已知限制見 [docs/DESKTOP-PET.md](docs/DESKTOP-PET.md)。3D 可離線使用；開發與打包才需要 Node.js。

代辦與助理（用法、模型設定、怎麼加新功能）見 [docs/ASSISTANT.md](docs/ASSISTANT.md)。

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
  assistant/                 助理核心：把白話交給 features/ 裡的功能，連接模型
  vendor/three/             three.js 0.170.0（MIT），桌寵離線 3D 用
features/todo/               代辦功能（資料、時間解析、畫面）
apps/                        studio / kiosk / gallery / embed / desktop-pet / vscode-pet
docs/EXTENDING.md            擴充指南（新增表情、動作、裝備、角色）
docs/DESKTOP-PET.md          桌寵安裝與打包
docs/ASSISTANT.md            代辦、模型設定、新增助理功能
```

## 擴充

新增表情、動作、裝備幾乎都只需要改 JSON，詳見 [docs/EXTENDING.md](docs/EXTENDING.md)。
常見需求：

- 新增裝備 → 在 `character/packs/` 新增或修改 equipment 包（同時寫 `svg` 與 `mesh`）
- 新增動作 → 在 actions 包加入關鍵影格
- 新增角色 → 複製 `character/doro/`，改資料，用 `?character=` 參數載入
- 看板內容 → 改 `apps/kiosk/script.json`

## 授權與協作

嘟嚕 Doro 的設計與開發為 **YCKAO & Ellie**。保留所有權利：公開供瀏覽，未經同意不得使用、修改或散布，見 [LICENSE](LICENSE)。第三方套件依其各自的授權。

參與前請先讀 [CONTRIBUTING.md](CONTRIBUTING.md)：這個 repo 是公開的，不可上傳個資、金鑰、內部網址或真實資料。安全問題請依 [SECURITY.md](SECURITY.md) 私下回報。
