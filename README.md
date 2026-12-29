# 嘟嚕 Doro

<img src="apps/desktop-pet/build/icon.png" width="160" alt="嘟嚕：圓滾滾的泥沼蠑螈，平眼皮、一顆小歪牙、橘色外鰓">

住在桌面上的原創泥沼蠑螈，懶得理你，但會幫你記事。同一份角色資料同時畫成 **2D（SVG）** 與 **3D（Three.js）**。

## 桌寵能做什麼

- **記代辦**：用平常的話說，自動分專案、期限、提醒與重複
- **看行事曆**：問「今天有哪些會議」「週四下午有空嗎」（Outlook、Google，只讀取）
- **筆記、專注計時、下班回顧**
- **換裝、換表情、換配色**，會走動、睡覺、看著滑鼠

白話理解使用你自己的模型（任何 OpenAI 相容服務，例如 Ollama）。代辦與筆記存在你的電腦；你說的話與目前的代辦會送到你設定的模型，會議內容不會。

## 快速開始

桌寵（需要 Node.js 22.12 以上；目前在 Windows 11 測試過，macOS 尚未完成）：

```powershell
cd apps/desktop-pet
npm.cmd ci
npm.cmd start
```

網頁版（工作室、圖鑑、看板，不用安裝任何東西）：

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1    # 打開 http://localhost:5173/
```

## 專案內容

| 位置 | 內容 |
|---|---|
| `character/` | 角色資料：造型、配色、表情、動作、裝備（JSON） |
| `packages/` | 共用核心、2D 與 3D 繪製、助理核心 |
| `features/` | 桌寵的功能，一個功能一個資料夾：`todo`、`notes`、`calendar`、`focus` |
| `apps/desktop-pet/` | 電腦桌寵（Electron） |
| `apps/vscode-pet/` | VS Code 側邊欄桌寵 |
| `apps/studio/`、`apps/gallery/` | 調整造型的工作室、表情與裝備圖鑑 |
| `apps/kiosk/`、`apps/embed/` | 全螢幕互動看板、一行 `<script>` 嵌入網站 |

## 文件

| 想知道 | 看這裡 |
|---|---|
| 桌寵安裝、操作、打包 | [docs/DESKTOP-PET.md](docs/DESKTOP-PET.md) |
| 代辦、行事曆、模型設定、新增功能 | [docs/ASSISTANT.md](docs/ASSISTANT.md) |
| 新增表情、動作、裝備、角色 | [docs/EXTENDING.md](docs/EXTENDING.md) |
| 接手開發：現況、待辦、注意事項 | [docs/HANDOVER.md](docs/HANDOVER.md) |
| 每個版本改了什麼 | [CHANGELOG.md](CHANGELOG.md) |
| 協作規則、哪些不能上傳 | [CONTRIBUTING.md](CONTRIBUTING.md)、[SECURITY.md](SECURITY.md) |

## 授權

設計與開發：**YCKAO & Ellie**。造型為原創，不使用任何既有角色的美術。

保留所有權利：公開供瀏覽，未經同意不得使用、修改或散布，見 [LICENSE](LICENSE)。第三方套件依其各自的授權。
