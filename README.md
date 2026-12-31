<div align="center">

# 嘟嚕 Doro

**住在桌面上的泥沼蠑螈。懶得理你，但會幫你記事。**

*A grumpy little mudpuppy who lives on your desktop and remembers things for you.*

<a href="https://yckao5888.github.io/doro_avatar/"><img src="docs/media/hero.gif" width="880" alt="三隻不同配色的嘟嚕：藍色的在跳舞，白色的揮手後抱頭，橘色的戴頭盔拿木棒"></a>

[**🎮 在瀏覽器裡跟牠玩**](https://yckao5888.github.io/doro_avatar/)　·　[🎨 工作室](https://yckao5888.github.io/doro_avatar/apps/studio/)　·　[📖 圖鑑](https://yckao5888.github.io/doro_avatar/apps/gallery/)　·　[📝 版本說明](CHANGELOG.md)

[![檢查](https://github.com/YCkao5888/doro_avatar/actions/workflows/check-private.yml/badge.svg)](https://github.com/YCkao5888/doro_avatar/actions/workflows/check-private.yml)
![Windows 11](https://img.shields.io/badge/Windows%2011-supported-2f7f8c)
![macOS](https://img.shields.io/badge/macOS%2013%2B-beta-2f7f8c)
![2D + 3D](https://img.shields.io/badge/2D%20%2B%203D-SVG%20%2F%20Three.js-a33d1f)

</div>

## 用說的就記好了

<img src="docs/media/card.gif" width="720" alt="在小卡輸入一句話，嘟嚕記成兩件代辦並設好提醒，接著回答後天下午的空檔">

點嘟嚕，或在任何程式按 `Ctrl+Alt+D`（Mac 是 `⌃⌥D`），打完就能收起來。

- 📝 **記代辦**：一句話講好幾件事，自動拆開並排好期限、提醒與重複
- 📅 **看行事曆**：問「今天有哪些會議」「週四下午有空嗎」（Outlook、Google，只讀取）
- ⏱️ **陪你專注**：計時的時候安靜坐著，時間到提醒你休息
- 🌙 **下班回顧**：今天做完什麼，剩下的一鍵移到下個工作日
- 🍮 **陪牠玩**：摸摸頭、放顆布丁讓牠走過去吃，丟球給牠撿，或讓牠跟著滑鼠走
- 🎩 **有自己的個性**：會走動、睡覺、看著滑鼠；能換裝、換表情、換配色
- 🔒 **用你自己的模型**：任何 OpenAI 相容服務，例如本機的 Ollama；斷網也能記事

預設設計下，代辦與筆記儲存於本機；你說的話與目前的代辦會送到你設定的模型，行事曆僅讀取顯示，不會主動送往語言模型。實際傳輸與隱私保護取決於你的設定及所選第三方服務的條款。

## 養一隻

需要 Node.js 22.12 以上。在 Windows 11 實際使用過；macOS 13 以上只在 GitHub 的 Mac 主機上自動測試過，安裝方式見 [桌寵說明](docs/DESKTOP-PET.md)。Mac 請把下面的 `npm.cmd` 換成 `npm`。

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
| `apps/kiosk/`、`apps/embed/` | 全螢幕互動看板、一行 `<script>` 嵌入網站的寵物、給網站用的小幫手 |
| `tools/` | 打包小幫手、測試、開發總覽、截圖、檢查個資 |

**文件**：[安裝與打包](docs/DESKTOP-PET.md)　·　[助理與模型設定](docs/ASSISTANT.md)　·　[網站小幫手](docs/ASSISTANT-WIDGET.md)　·　[新增表情與裝備](docs/EXTENDING.md)　·　[接手開發](docs/HANDOVER.md)　·　[開發進度](docs/STATUS.md)　·　[協作規則](CONTRIBUTING.md)　·　[回報安全問題](SECURITY.md)

## 授權與免責聲明

Copyright (c) 2026 **YCKAO & Ellie**. All rights reserved. 以下是摘要，以 [LICENSE](LICENSE) 為準。

概念靈感源自自然界生物（泥沼蠑螈）與常見視覺元素。具體線條、結構與程式碼由作者設計、選擇與編修，開發過程使用 AI 工具輔助；權利主張不含通用與第三方要素。目前名稱（嘟嚕 Doro）與展示網址可能隨專案規劃調整。

| 範圍 | 可以做什麼 |
|---|---|
| 程式碼與文件 | 個人非商業的本機下載、執行、測試與自用修改；散布、對外架設或商用須事前書面同意 |
| `character/`、`docs/media/` 的預設角色 | 同上，且不得單獨擷取、製作周邊或對外提供改作，見 [素材說明](character/LICENSE-ASSETS) |
| 你依格式自製的原創角色包 | 權利屬於你，但不得夾帶預設角色資產或侵害他人權利 |

- **嵌入與展示站**：`apps/embed/` 與 GitHub Pages 僅供展示與個人非商業測試。個人非商業網站可引用官方展示網址，不得自行架設；不保證持續可用，也不保證連結長期不變。
- **第三方與商標**：套件依其各自的授權，見 [第三方聲明](THIRD_PARTY_NOTICES.md)。Windows、VS Code、Outlook、Google、OpenAI、Ollama、Three.js 等名稱屬於各自的權利人，提及不代表合作或背書。
- **免責**：按「現狀」（AS IS）提供，不附任何擔保；在法律允許的最大範圍內，作者不對使用所生的損害負責，包括 API 費用、模型輸出錯誤與資料遺失。
- **權利異議與商業授權**：請開 [Issue](https://github.com/YCkao5888/doro_avatar/issues)。內容是公開的，請勿張貼個資或機密。參與方式見 [CONTRIBUTING.md](CONTRIBUTING.md)。
