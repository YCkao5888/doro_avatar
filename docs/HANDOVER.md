# 交接文件

給接手的人或新的 agent：先讀這份，再依要做的事打開對應文件。這裡只寫**現在**的狀況；過去改了什麼看 [CHANGELOG.md](../CHANGELOG.md) 與 `git log`。

- 版本：0.18.1
- 更新日期：2027-01-02
- 分支：只有 `main`，版本標籤 `vX.Y.Z`

功能現況、下一步、等使用者決定的事都在 [STATUS.md](STATUS.md)；`node tools/dashboard.mjs` 會產生圖像化的總覽頁。工作流程與資源限制在 `.claude/skills/dev-workflow/SKILL.md`。

## 要改什麼，看哪裡

| 要改 | 從這裡開始 | 說明文件 |
|---|---|---|
| 表情、動作、裝備、台詞 | `character/` 的 JSON | [EXTENDING.md](EXTENDING.md)、`.claude/skills/avatar-content/SKILL.md` |
| 動作帶出來的東西：桌子、車子、乘客 | `character/packs/props.*.json`、`packages/core/scene.js`；2D 畫在 `prop-svg.js`，3D 在 `prop-mesh.js` | EXTENDING.md 的「動作的道具」 |
| 身形、臉、動畫 | `packages/core/`，2D 與 3D 兩個 renderer 要一起改 | EXTENDING.md |
| 聽懂使用者的話 | `packages/assistant/`、各功能的 `feature.js`（`guide` 與 `tools`） | [ASSISTANT.md](ASSISTANT.md) |
| 某個功能的行為 | `features/<名稱>/model.js` | ASSISTANT.md |
| 給網站用的小幫手 | `apps/embed/assistant-widget.js`；打包在 `tools/package-assistant.mjs`。介面 v1 的名稱與意義不能改，只能加選用的功能；不要加入任何網站專屬的內容 | [ASSISTANT-WIDGET.md](ASSISTANT-WIDGET.md) |
| 行事曆來源 | `apps/desktop-pet/calendar-source.js` | ASSISTANT.md |
| 跟隨、餵食、丟球的走位 | `apps/desktop-pet/play.js`、`lib.js` 的 `goalBeside`、`rollBall`；反應在 `packages/core/behavior.js`。網頁版在 `assistant-widget.js` 與 `packages/core/ball.js`，球的算法要和 `lib.js` 相同（有測試比對） | [DESKTOP-PET.md](DESKTOP-PET.md) |
| 自己找事做：打字、寫字、騎車的時機 | `character.json` 的 `behavior`（頻率）、`packages/core/behavior.js` 的 `own` 與 `occupy()`；移動在 `pet.js` 的 `tick()` 與 `lib.js` 的 `walkStep` | EXTENDING.md 的「個性」 |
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

在專案根目錄執行。每組測試檢查什麼、何時要跑寫在 `tests/suites.json`，結果自動記在 `tests/results.json`：

```powershell
node tools/test.mjs                # 列出每組測試與上次結果，標出要重測的
node tools/test.mjs changed        # 只跑檔案改過、還沒重測的
node tools/test.mjs all            # 發布前全部跑，包含打包
```

預設是低負載的 Eco 模式；電腦閒著時加 `--mode performance` 比較快。瀏覽器測試單獨執行時用 `JOBS` 調整同時開幾個，`ONLY=<組>` 只跑一組。

要自己指定模型的測試不在裡面：

| 指令（在 `apps/desktop-pet`） | 檢查什麼 | 何時跑 |
|---|---|---|
| `node ../../packages/assistant/test/model-eval.mjs http://<主機>:<埠>/v1` | 真實模型聽得懂，要全對。金鑰放 `MODEL_API_KEY`，免費服務加 `EVAL_ROUNDS=1`、`EVAL_PARALLEL=1`（見 ASSISTANT.md） | 改到提示詞或工具說明 |
| 在根目錄，`BROWSER=<firefox.exe 的路徑> node tests/assistant-widget-browser.mjs` | 小幫手在真的 Firefox（從 Mozilla 下載安裝檔，加 `/ExtractDir=<資料夾>` 只解壓縮、不安裝） | 改到小幫手、2D 繪製或說話框 |

Mac 的測試由 GitHub Actions 的「打包 macOS 桌寵」執行。**使用者要求暫停自動執行，只留手動**：Apple 晶片的主機常排不到，整次會顯示失敗。不要自行恢復或觸發，等使用者說要做 Mac 時再跑。每一步的結果由 `tools/ci-step.sh` 寫成註記，小張截圖由 `tools/ci-image.sh` 分段寫入，不登入也能從公開 API 讀到。只在 Mac 上跑的 `test/mac.js` 檢查小卡的焦點與貼上。

外觀的回歸測試是 `tests/visual/run-visual.ps1`，用法在檔頭。`DORO_TEST_OUTLOOK=1` 會讓 `smoke:assistant` 讀取真實的 Outlook，只顯示件數。

## 發布一個版本

1. 改 `apps/desktop-pet/package.json` 與 `package-lock.json` 的版本號。
2. `CHANGELOG.md` 最上面加一段，寫使用者看得懂的話（會顯示在桌寵的設定裡）。
3. 更新這份文件的版本、日期，以及 [STATUS.md](STATUS.md) 的功能、待辦與實機驗證；行為有變的功能更新對應文件。README 只在重點改變時才動。套件有增減或升級時，更新 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
4. `node tools/test.mjs all`，包含打包並測打包後的 `dist/win-unpacked/Doro Pet.exe`。有 FAIL 或 NOT TESTED 就還不能發布。改到提示詞或工具說明時，另外跑模型測試。目前只發布原始碼，執行檔不上傳。
5. Commit，加上 `vX.Y.Z` 標籤，push。Mac 測試不會自動執行。

文件檢查會擋下：版本號不一致、連結或路徑失效、新功能或新應用沒寫進文件。內容寫得對不對，仍要自己讀一遍。

## 踩過的坑

- **不要用 PowerShell 遙控瀏覽器**：防毒軟體（Kaspersky）會當成木馬刪掉，截圖用 `node tools/screenshot.mjs`。檔案無故消失時先看防毒紀錄。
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
- **`smoke:assistant` 在快到午夜時會失敗**（23:58 在 `#badge` 那行失敗，0.10.2 也一樣，過了午夜就通過；確切原因還沒查，B-07）。遇到時換個時間再跑。
- **小幫手的尺寸**：間距、字級、框線都以 132×144 的容器為基準乘上倍率（`scale`），最小 0.8。手上的東西會超出容器，站到目標旁時由 `outline()` 多留寬度。
- **在 Firefox 測試**：`tests/browsers.mjs` 把測試用到的指令換成 Firefox 的。視窗沒有焦點時按鍵不會觸發按鈕；連點與甩球要一次送出，分開送會隔 0.2 秒以上，就不算連點或甩了。
- **小幫手的食物和球**：掛在角色的外框上定位，所以每一格都要先移動角色再擺放（`put()`），順序反了會抖動。
- **說話框的位置**：小幫手量的是畫出來的輪廓（`svg-renderer.js` 的 `extent()`），不是容器。放上面還是下面看站定時的頭頂（`rest`），否則跳動時會來回換邊。
- **指物的手臂**：角度與長度在 `packages/core/body-shape.js` 的 `solveArm`，目標方向在 `animation.js` 的 `Aim`。`shoulder()` 刻意用靜止時的肩膀位置；用會跟著動作起伏的位置，牠站定後會一直抖。
- **動作的道具**：手腳的位置只在 `scene.js` 算，兩個 renderer 共用。改車把或桌子後要看最胖最矮、最瘦最高的身形：車把（`grip`）跟著肩膀，桌子（`push`）讓開肚子，遮陽棚（`rise`）讓開帽子。乘客是另一個 renderer 畫的，沒有自己的車，所以道具的程式都要先看是不是乘客（`host`）。視角要一致：桌面上的東西平放（`flat`、`tip`），騎車時 2D 的身體也轉成斜側面（`svg-renderer.js` 的 `SIDE`），遠側的手腳畫在身體和車架後面。改完要放大逐格看，縮圖看不出手臂穿模。
- **自己做的動作（`own`）**：不算互動，所以照樣 60 秒後睡著；任何指令都先 `wake()`，它會把車子和桌子收起來。新的指令不要繞過 `wake()`。
- **騎車的速度與寬度**：由 renderer 的 `rideSpan()` 量實際畫出來的大小，因為雙人車會縮小。上車後 0.3 秒才量、才出發；太早量會拿到縮放途中的數字。
- **坐上桌子或車子時頭會變高**：說話框在 `action` 事件時重新擺放（`pet.js` 的 `raised()`），只在說話時擺會蓋到頭。
- **頭上的數字**：每畫一格就照頭的輪廓重新擺（兩個 renderer 的 `headEdge()`，由 `FrameLoop` 的 `after` 呼叫）。3D 的迴圈比頁面晚開始，也會在切換 2D／3D 時換新，所以要用 `followHead()` 重新接上。
- **測試要關掉 `hobbies`**：不然牠會在量位置時自己騎走。
- **`smoke:bubble` 偶爾會隨機失敗一兩種**，每次是不同的情況（0.13.0 就有，四次中一次）。看起來是視窗大小還沒改完就量，還沒查證（B-06）。再跑一次會過就不是真的切到；同一種情況一直失敗才是。
- **大型 iCal** 在主程序解析，計算途中要定期讓出（`breathe()`），不然嘟嚕會卡住。
- **電腦很忙時，走位與畫面的測試會失敗**：處理器接近滿載時，瀏覽器測試出現過逾時與位置不對，單獨重跑就通過。先看負載，再判斷是不是真的壞了。
