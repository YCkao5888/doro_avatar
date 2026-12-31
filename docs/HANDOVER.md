# 交接文件

給接手的人或新的 agent：先讀這份，再依要做的事打開對應文件。這裡只寫**現在**的狀況；過去改了什麼看 [CHANGELOG.md](../CHANGELOG.md) 與 `git log`。

- 版本：0.16.0
- 更新日期：2026-12-31
- 分支：只有 `main`，版本標籤 `vX.Y.Z`

## 現況

| 部分 | 狀態 |
|---|---|
| 角色（2D／3D）、工作室、圖鑑、看板、嵌入 | 完成，穩定 |
| 網站小幫手（`apps/embed/assistant-widget.js`，介面 v1） | 完成，能打包成獨立資料夾，可固定或走動指引（跑、走、指著目標、標示框、指某一行文字）；使用中可以移動容器或搬進 `<dialog>`，拖移後不算點擊；可以縮放、換裝、換配色、餵食、丟球，說話框有深色版；在 Edge 實測過，**Firefox、Safari、實體手機、報讀軟體還沒測**，也還沒接到真的網站 |
| Windows 桌寵：代辦、筆記、行事曆、專注計時 | 完成；免安裝版實際執行測過，安裝版只確認能產出 |
| 互動：摸頭、餵食、跟著滑鼠走、丟球 | 完成；以模擬的滑鼠在三個螢幕測過 |
| Outlook 行事曆 | 完成，以真實的 Outlook 測過（只限傳統版） |
| Google 行事曆 | 完成；以公開行事曆與測試資料驗證，**還沒有用真正的私人網址測過** |
| VS Code 桌寵 | 完成，能打包 |
| macOS 桌寵 | 完成；只在 GitHub 的 Mac 主機上自動測過（Intel 沒測 3D 與互動），**還沒在真的 Mac 上用過** |
| 模型 | 使用者的電腦用 Gemini 免費額度（`gemini-3.5-flash-lite`，0.10.2 的理解測試 39 句全對、約 3 秒）。本機的 `qwen2.5:14b`（Ollama，12 GB 顯示卡）對 95%，但放不進顯示卡，每句約 30 秒；縮小對話空間或改用 `gemma-4-12B` 還沒測。設定方式見 [ASSISTANT.md](ASSISTANT.md) 的「模型」 |
| 打包工具 | electron-builder 26.18.0 底下有弱點的 minimatch、semver、tar 用 `package.json` 的 `overrides` 換成修好的版本；Windows 打包測過，**Mac 打包還沒測**。electron-builder 出了修好的版本後可以拿掉 `overrides` |

## 下一步

1. **在真的 Mac 上確認**（使用者說 Apple 的部分之後再做）：清單在 [DESKTOP-PET.md](DESKTOP-PET.md) 的「macOS」。
2. 收集實際使用的回饋。還沒排進版本的想法：每兩週／每年的重複、多個 Google 日曆、由嘟嚕新增會議（要改用正式授權）、手機同步。

等使用者決定：

- **小幫手的使用範圍**：LICENSE 不允許商用與對外架設，放進任何營運中的網站前，要先由著作權人書面同意。
- 英文名 Doro 與《NIKKE》的 DORO 同名，商用或做周邊前要處理，見 [查證](../artifacts/doro/name-check.md)。
- 授權目前是「保留所有權利」，允許個人非商業的本機使用，不收外部 PR，見 [LICENSE](../LICENSE)。是否改為開源或雙重授權尚未決定。
- 公開的聯絡信箱：目前用 GitHub Issues。要改用信箱時，`tools/check-private.sh` 也要放行那個地址，否則 commit 會被擋下。
- `index.html` 與 `character/doro/character.json` 仍寫「原創」，與 README 的說法不同，下次改介面或角色資料時一併處理。

## 要改什麼，看哪裡

| 要改 | 從這裡開始 | 說明文件 |
|---|---|---|
| 表情、動作、裝備、台詞 | `character/` 的 JSON | [EXTENDING.md](EXTENDING.md)、`.claude/skills/avatar-content/SKILL.md` |
| 身形、臉、動畫 | `packages/core/`，2D 與 3D 兩個 renderer 要一起改 | EXTENDING.md |
| 聽懂使用者的話 | `packages/assistant/`、各功能的 `feature.js`（`guide` 與 `tools`） | [ASSISTANT.md](ASSISTANT.md) |
| 某個功能的行為 | `features/<名稱>/model.js` | ASSISTANT.md |
| 給網站用的小幫手 | `apps/embed/assistant-widget.js`；打包在 `tools/package-assistant.mjs`。介面 v1 的名稱與意義不能改，只能加選用的功能；不要加入任何網站專屬的內容 | [ASSISTANT-WIDGET.md](ASSISTANT-WIDGET.md) |
| 行事曆來源 | `apps/desktop-pet/calendar-source.js` | ASSISTANT.md |
| 跟隨、餵食、丟球的走位 | `apps/desktop-pet/play.js`、`lib.js` 的 `goalBeside`、`rollBall`；反應在 `packages/core/behavior.js`。網頁版在 `assistant-widget.js` 與 `packages/core/ball.js`，球的算法要和 `lib.js` 相同（有測試比對） | [DESKTOP-PET.md](DESKTOP-PET.md) |
| 食物、玩具 | `character/packs/equipment.food.json`、`equipment.toys.json` | EXTENDING.md |
| 視窗、快捷鍵、通知、存檔 | `apps/desktop-pet/assistant-host.js`、`main.js` | [DESKTOP-PET.md](DESKTOP-PET.md) |

線上互動頁是根目錄的 `index.html`，由 GitHub Pages 直接從 `main` 提供，push 後自動更新。README 的動圖在 `docs/media/`，造型或小卡外觀改變後重做（需要 Python 與 Pillow）：

```powershell
cd apps/desktop-pet
npx.cmd electron scripts/make-readme-media.js <暫存資料夾>
python ../../tools/frames-to-gif.py <暫存資料夾>
```

架構上不能違反的規則在 [CLAUDE.md](../CLAUDE.md) 的 Architecture rules。

## 和使用者合作的方式

- 評估與規劃先問使用者；同意後，開發、測試、commit、標籤、push 一路做完再回報。
- 用繁體中文，結果據實說：沒測的、失敗的、猜測的都要講明。
- 使用者重視：日常操作要輕（小卡、快捷鍵、泡泡），大視窗只用來整理和設定；錯誤訊息要說出真正的原因；模型以免費、可自架為原則。
- 已確認的設計：**沒連到模型時仍要能記代辦**（斷網也能用），照原文記下並說明沒連到模型。「牛奶買好了」因此會被記成新的一件，這是接受的取捨，不要為了它改成拒絕記錄。

## 測試

| 指令（在 `apps/desktop-pet`） | 檢查什麼 | 何時跑 |
|---|---|---|
| `npm.cmd test` | 單元測試與文件檢查，數秒 | 每次修改 |
| `npm.cmd run smoke:assistant` | 真的啟動桌寵操作一遍，約半分鐘 | 改到桌寵或功能 |
| `npm.cmd run smoke` | 3D 真的有畫出來 | 改到繪製或外殼 |
| `npm.cmd run smoke:bubble` | 泡泡在各種大小、位置都完整，約半分鐘 | 改到泡泡、視窗大小或說的話變長 |
| `npm.cmd run smoke:play` | 跟隨、餵食、丟球、摸頭，用假的滑鼠座標，約一分鐘 | 改到互動、走動或外殼 |
| `node ../../tests/assistant-widget-browser.mjs` | 網站小幫手與嵌入寵物，用真的瀏覽器，約一分鐘；電腦忙時加 `JOBS=2` | 改到 `apps/embed/`、`packages/ui/`、2D 繪製、`Avatar` 或走路、跑步、指物的動作 |
| `node test/assistant.mjs "<打包後的 exe>"` | 打包後仍正常 | 每個版本 |
| `node ../../packages/assistant/test/model-eval.mjs http://<主機>:<埠>/v1` | 真實模型聽得懂，要全對。金鑰放 `MODEL_API_KEY`，免費服務加 `EVAL_ROUNDS=1`、`EVAL_PARALLEL=1`（見 ASSISTANT.md） | 改到提示詞或工具說明 |

Mac 的測試由 GitHub Actions 的「打包 macOS 桌寵」執行。**使用者要求暫停自動執行，只留手動**：Apple 晶片的主機常排不到，整次會顯示失敗。不要自行恢復或觸發，等使用者說要做 Mac 時再跑。每一步的結果由 `tools/ci-step.sh` 寫成註記，小張截圖由 `tools/ci-image.sh` 分段寫入，不登入也能從公開 API 讀到。只在 Mac 上跑的 `test/mac.js` 檢查小卡的焦點與貼上。

外觀的回歸測試是 `tests/visual/run-visual.ps1`，用法在檔頭。`DORO_TEST_OUTLOOK=1` 會讓 `smoke:assistant` 讀取真實的 Outlook，只顯示件數。

## 發布一個版本

1. 改 `apps/desktop-pet/package.json` 與 `package-lock.json` 的版本號。
2. `CHANGELOG.md` 最上面加一段，寫使用者看得懂的話（會顯示在桌寵的設定裡）。
3. 更新這份文件的版本、日期、現況與下一步；行為有變的功能更新對應文件。README 只在重點改變時才動。套件有增減或升級時，更新 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
4. 跑上表的測試。打包用 `npx.cmd electron-builder --win dir --publish never`，測 `dist/win-unpacked/Doro Pet.exe`。目前只發布原始碼，執行檔不上傳。
5. Commit，加上 `vX.Y.Z` 標籤，push。Mac 測試不會自動執行。

文件檢查會擋下：版本號不一致、連結或路徑失效、新功能或新應用沒寫進文件。內容寫得對不對，仍要自己讀一遍。

## 踩過的坑

- **使用者的嘟嚕可能正開著**：它從 `node_modules` 執行，不要結束它，也不要在這時跑 `npm ci`（會刪到一半）；用 `npm install`。測試用獨立的設定資料夾，可以同時跑。
- **開發版直接執行工作目錄的檔案**：改到一半時使用者若重開嘟嚕，會看到半成品的錯誤（0.4 開發途中發生過）。改主程序的檔案要一次改完，並馬上跑 `npm.cmd test`（會檢查語法）。
- **隱藏的視窗每秒只收到一次滑鼠移動**：測試要在頁面裡 `dispatchEvent`，不要用 `sendInputEvent`。
- **打包會連 GitHub 下載 Electron**（約 159 MB），連不上時會一直等。離線做法見 DESKTOP-PET.md 的「打包」。
- **`npm install <套件>` 會重新排版整個 `package.json`**，提交前看 diff。
- **換行**：Windows 上檔案多為 CRLF，用腳本改檔要保留；`sed` 加 `-b`。`.sh` 與 hook 必須是 LF。
- **模型輸出的欄位順序就是 schema 宣告的順序**：`plan` 要在 `commands` 前面，`repeat` 要在 `due` 前面，否則準確度下降。
- **模型會去改已完成的代辦**：最近 8 件已完成的也會送給模型（讓使用者能改回未完成），模型看到同名的就會修改它，但已完成的不會提醒。所以 `features/todo/feature.js` 的 `run()` 把對已完成代辦的修改、延期一律改成新增一件，提示詞也有交代。
- **模型會算錯日期、漏掉幾點**：日期一律由 `when.js` 換算；行事曆另外用原句補回時刻（`exact()`）。
- **小卡的焦點**：收起前要先降層再 `blur()`，否則鍵盤留在看不見的視窗。視窗要預先建立，否則按快捷鍵後打的字會掉。
- **Mac 沒有「編輯」選單時，⌘C、⌘V 在輸入框沒有作用**，所以 `main.js` 在 Mac 保留選單。小卡用 `type: 'panel'`，才不會搶走前面的程式。
- **Electron 45 的 `clipboard.readText()` 回傳 Promise**，要 `await`。
- **GitHub 的註記一則最多 4096 字元**，超過會被切掉。Intel 的 Mac 主機沒有顯示卡，不能測 3D 與互動。
- **Outlook 只能在它開著時讀**，不會替使用者啟動。測試時不要印出會議內容。
- **`smoke:assistant` 在快到午夜時會失敗**（23:58 在 `#badge` 那行失敗，0.10.2 也一樣，過了午夜就通過；確切原因還沒查）。遇到時換個時間再跑。
- **小幫手的尺寸**：間距、字級、框線都以 132×144 的容器為基準乘上倍率（`scale`），最小 0.8。手上的東西會超出容器，站到目標旁時由 `outline()` 多留寬度。
- **小幫手的食物和球**：掛在角色的外框上定位，所以每一格都要先移動角色再擺放（`put()`），順序反了會抖動。
- **說話框的位置**：小幫手量的是畫出來的輪廓（`svg-renderer.js` 的 `extent()`），不是容器。放上面還是下面看站定時的頭頂（`rest`），否則跳動時會來回換邊。
- **指物的手臂**：角度與長度在 `packages/core/body-shape.js` 的 `solveArm`，目標方向在 `animation.js` 的 `Aim`。`shoulder()` 刻意用靜止時的肩膀位置；用會跟著動作起伏的位置，牠站定後會一直抖。
- **`smoke:bubble` 偶爾會隨機失敗一兩種**，每次是不同的情況（0.13.0 就有，四次中一次）。看起來是視窗大小還沒改完就量，還沒查證。再跑一次會過就不是真的切到；同一種情況一直失敗才是。
- **大型 iCal** 在主程序解析，計算途中要定期讓出（`breathe()`），不然嘟嚕會卡住。

還沒找到原因的現象（各只出現過一次）：

- 0.4 測試時大視窗曾超過 15 秒沒有回應。
- 0.8.0 時「我明天下午有空嗎」沒有直接回答，而是去問模型；同一句無法重現。
