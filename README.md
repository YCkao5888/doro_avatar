<div align="center">

# 嘟嚕 Doro

**住在桌面上的泥沼蠑螈。懶得理你，但會幫你記事。**

*A grumpy little mudpuppy who lives on your desktop and remembers things for you.*

<a href="https://yckao5888.github.io/doro_avatar/"><img src="docs/media/hero.gif" width="880" alt="三隻不同配色的嘟嚕：藍色的在跳舞，白色的揮手後抱頭，橘色的戴頭盔拿木棒"></a>

[**🎮 在瀏覽器裡跟牠玩**](https://yckao5888.github.io/doro_avatar/)　·　[🎨 工作室](https://yckao5888.github.io/doro_avatar/apps/studio/)　·　[📖 圖鑑](https://yckao5888.github.io/doro_avatar/apps/gallery/)　·　[📝 版本說明](CHANGELOG.md)

[![檢查](https://github.com/YCkao5888/doro_avatar/actions/workflows/check-private.yml/badge.svg)](https://github.com/YCkao5888/doro_avatar/actions/workflows/check-private.yml)
![Windows 11](https://img.shields.io/badge/Windows%2011-supported-2f7f8c)
![2D + 3D](https://img.shields.io/badge/2D%20%2B%203D-SVG%20%2F%20Three.js-a33d1f)

</div>

## 用說的就記好了

<img src="docs/media/card.gif" width="720" alt="在小卡輸入一句話，嘟嚕記成兩件代辦並設好提醒，接著回答後天下午的空檔">

點嘟嚕，或在任何程式按 `Ctrl+Alt+D`，打完就能收起來。

- 📝 **記代辦**：一句話講好幾件事，自動拆開並排好期限、提醒與重複
- 📅 **看行事曆**：問「今天有哪些會議」「週四下午有空嗎」（Outlook、Google，只讀取）
- ⏱️ **陪你專注**：計時的時候安靜坐著，時間到提醒你休息
- 🌙 **下班回顧**：今天做完什麼，剩下的一鍵移到下個工作日
- 🎩 **有自己的個性**：會走動、睡覺、看著滑鼠；能換裝、換表情、換配色
- 🔒 **用你自己的模型**：任何 OpenAI 相容服務，例如本機的 Ollama；斷網也能記事

代辦與筆記存在你的電腦。你說的話與目前的代辦會送到你設定的模型，會議內容不會。

## 養一隻

需要 Node.js 22.12 以上。目前在 Windows 11 測試過，macOS 尚未完成。

```powershell
git clone https://github.com/YCkao5888/doro_avatar.git
cd doro_avatar/apps/desktop-pet
npm.cmd ci
npm.cmd start
```

只想看網頁版，不用安裝任何東西，在專案根目錄執行 `powershell -ExecutionPolicy Bypass -File serve.ps1`，再打開 http://localhost:5173/。

## 裡面有什麼

同一份 JSON 角色資料，同時畫成 2D（SVG）與 3D（Three.js）。加表情、動作、裝備通常只要改 JSON。

| 位置 | 內容 |
|---|---|
| `character/` | 造型、配色、表情、動作、裝備 |
| `packages/` | 共用核心、2D 與 3D 繪製、助理核心 |
| `features/` | 桌寵的功能：`todo`、`notes`、`calendar`、`focus` |
| `apps/desktop-pet/`、`apps/vscode-pet/` | 電腦桌寵、VS Code 側邊欄桌寵 |
| `apps/studio/`、`apps/gallery/` | 調整造型的工作室、圖鑑 |
| `apps/kiosk/`、`apps/embed/` | 全螢幕互動看板、一行 `<script>` 嵌入網站 |

**文件**：[安裝與打包](docs/DESKTOP-PET.md)　·　[助理與模型設定](docs/ASSISTANT.md)　·　[新增表情與裝備](docs/EXTENDING.md)　·　[接手開發](docs/HANDOVER.md)　·　[協作規則](CONTRIBUTING.md)　·　[回報安全問題](SECURITY.md)

## 授權

設計與開發：**YCKAO & Ellie**。造型為原創，不使用任何既有角色的美術。

保留所有權利：公開供瀏覽，未經同意不得使用、修改或散布，見 [LICENSE](LICENSE)。第三方套件依其各自的授權。
