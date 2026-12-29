# 桌寵：Windows、macOS、VS Code

同一隻嘟嚕、同一份角色資料，有兩種外殼：

| 外殼 | 位置 | 說明 |
|---|---|---|
| 電腦桌寵（Windows／macOS） | `apps/desktop-pet/` | Electron 透明視窗，住在桌面上 |
| VS Code 擴充 | `apps/vscode-pet/` | 住在檔案總管側邊欄，也能在編輯區開啟 |

3D 用的 three.js 已放在 `packages/vendor/three/`，兩者都不需要網路。例外只有電腦桌寵的助理功能：連到你自己設定的模型位址，以及你有連接時的 Google 行事曆。網頁版（工作室、看板、嵌入）不受影響，仍然不需要 Node 或 npm。

## 測試狀態

| 平台 | 狀態 |
|---|---|
| Windows 11 x64，免安裝版 | 已實際執行測試 |
| Windows 11 x64，安裝版 | 能產出，**尚未實際安裝測試** |
| macOS，Apple 晶片 | 在 GitHub 的 Mac 主機上自動測過開發版與打包版：代辦、互動、泡泡、3D、小卡焦點與貼上。**還沒有人在自己的 Mac 上用過** |
| macOS，Intel | 同上，但主機沒有顯示卡，**3D、互動與泡泡沒有測** |
| VS Code 1.151（Windows） | 已實際載入並安裝測試；其他系統與較舊版本未測 |

## Windows

1. 執行 `DoroPet-<版本>-portable.exe`（免安裝），或用 `DoroPet-<版本>-setup.exe` 安裝到自己的帳號（不需要系統管理員）。
2. 程式沒有程式碼簽章，從網路下載後第一次開啟時，SmartScreen 可能顯示「Windows 已保護您的電腦」。確認檔案是自己打包或來源可信，再按「其他資訊」→「仍要執行」。不需要、也不建議關閉 SmartScreen 或防毒。
3. 有開啟「智慧型應用程式控制」的電腦可能直接封鎖未簽章程式，而且沒有單一程式的例外。這時請用 VS Code 版，或等有簽章的版本。

免安裝版每次啟動要先解壓縮到暫存資料夾，會比安裝版慢幾秒。

免安裝版執行時約佔 750 MB 暫存空間，從選單「結束」會自動清掉。被強制結束時會留下 `%TEMP%\ns*.tmp` 資料夾；下次開啟免安裝版約 15 秒後，會清掉超過 10 分鐘沒更動、確認是嘟嚕留下且沒在使用的資料夾（請不要把自己的檔案放進去）。解壓縮到一半就中斷的殘留認不出來，不會自動清。關機或登出時會不會留下尚未測試。

## macOS

需要 macOS 13 以上。Apple 晶片用 `arm64`，Intel 用 `x64`。

目前不提供執行檔下載。可以照 README 從原始碼執行（指令用 `npm`），或自己打包，見下方「打包」。

1. 打開 dmg，把 Doro Pet 拖到「應用程式」。
2. 程式只有臨時簽章（ad-hoc），沒有 Apple 開發者簽章與公證，Gatekeeper 第一次會擋下來。確認來源可信後，到「系統設定 → 隱私權與安全性」，在這個程式的訊息旁按「強制打開」。這只允許這一個程式；不需要、也不建議關閉 Gatekeeper。
3. 嘟嚕不會出現在 Dock，請從選單列的小圖示操作與結束。

設計上會顯示在所有 Spaces 與全螢幕程式上方。快捷鍵是 `⌃⌥D`；叫出小卡時，原本的程式仍在最前面，收起後可以接著打字。讀取電腦上的 Outlook 只限 Windows。

自動測試測不到，要在真的 Mac 上確認：

- 第一次開啟時的安全性提示，照上面的步驟能不能打開
- 系統通知會不會跳（不會跳時，嘟嚕和小卡仍會提醒）
- 更新版本後，鑰匙圈會不會要求重新允許
- 全螢幕程式上方能不能叫出小卡；多個螢幕時走動與貼邊是否正常
- 登入時自動啟動；摸頭、丟球、跟隨的手感

## 操作

- 摸頭：滑鼠在頭上來回移動，不用按。停住不動則會說代辦。
- 餵食：右鍵 →「餵食」，食物會跟著滑鼠，點一下放下，牠會走過去吃；按右鍵收回。30 秒沒吃到會自動消失。
- 丟球：右鍵 →「丟球」，按住甩一下再放開。球留在放手時所在的螢幕，嘟嚕撿回來後放在滑鼠旁，抓起來可以再丟；按右鍵或 15 秒沒動就收起。
- 跟著滑鼠走：右鍵選單打開。滑鼠離牠遠了才會起身，停在旁邊；點牠、拖牠或 10 分鐘後停止，專注計時期間不能用。小卡開著時牠會停下來等。
- 點一下：戳牠，並打開小卡（記事、看代辦，見 [ASSISTANT.md](ASSISTANT.md)）。按住拖曳：搬家。右鍵：選單。只有畫出來的角色會接收滑鼠，周圍透明的地方可以直接點到後面的視窗。
- 系統匣／選單列圖示：同一份選單。Windows 左鍵點圖示可隱藏或顯示。
- 選單：記事與看代辦、今天的回顧、整理代辦與設定、表情、動作、裝備、配色、2D／3D、大小、會走動、匯入 `snapshot.json`。
- **看著滑鼠**：預設開啟，嘟嚕偶爾會看向游標。只取游標座標換算方向，不記錄；隱藏、睡覺、拖曳時不會讀取。
- **滑鼠完全穿透**：連角色本體都不接收滑鼠，只能從系統匣／選單列關掉。
- **登入時自動啟動**：預設關閉。免安裝版登記的是目前 exe 的位置，搬動或刪除 exe 前請先關掉這個選項。
- 只會有一隻；再次開啟程式會把牠叫出來。拔掉螢幕或改解析度時，會回到看得到的地方。碰到螢幕邊緣以角色身體為準。

設定存在 `pet-settings.json`：Windows 在 `%APPDATA%\Doro Pet\`，macOS 在 `~/Library/Application Support/Doro Pet/`。解除安裝不會刪除設定。

## VS Code

安裝：擴充功能檢視右上角「…」→「從 VSIX 安裝…」，選 `doro-pet-<版本>.vsix`。沒有上架到市集。

安裝後在檔案總管側邊欄最下方找「嘟嚕 Doro」，太小的話把區塊往上拉高。嘟嚕會隨區塊高度放大。滑鼠在區塊內移動時牠會看過來。在嘟嚕上按右鍵、用標題列按鈕，或在命令選擇區輸入「嘟嚕」來操作。

| 設定 | 預設 | 說明 |
|---|---|---|
| `doroPet.reactions` | 開 | 錯誤變多時抱頭、全部清空時開心 |
| `doroPet.walk` | 開 | 自己走動 |

只使用錯誤的「數量」，不讀程式碼、檔名或錯誤內容，沒有遙測，也不連網。

## 開發

需要 Node.js LTS（22.12 以上）。

```powershell
cd apps/desktop-pet
npm ci             # 嘟嚕正開著時改用 npm install
npm start          # 開發版（選單多了「開發者工具」，自動啟動停用）
npm test           # 單元測試與文件檢查
npm run smoke      # 真的啟動一次，確認 3D 有畫出來且沒有外部連線
npm run smoke:assistant   # 真的啟動一次，操作代辦視窗
# test/release/ 內是打包後免安裝版的驗收腳本（用法見檔頭；會啟動真的 exe，clean.mjs 必須用隔離的 TEMP）
npm run icons      # 角色造型改變後，重畫所有圖示（含 VS Code 的）
```

VS Code 擴充不用安裝任何東西就能開發，直接讀取專案內的 `packages/` 與 `character/`：

```powershell
code --extensionDevelopmentPath="$PWD\apps\vscode-pet"
```

外殼的結構：

- `assistant-host.js` 代辦與助理（視窗 `panel.*`），結構見 [ASSISTANT.md](ASSISTANT.md)。
- `main.js` 視窗、選單、系統匣；`lib.js` 不依賴 Electron 的部分；`pet.js` 頁面；`preload.js` 兩者間的橋。
- 頁面由只綁 `127.0.0.1` 的小伺服器提供，只開放 `packages/`、`features/`、`character/` 與桌寵頁面。頁面在 sandbox 內執行，不能使用 Node，CSP 禁止外部資源。
- 視窗比角色大：四周留白給側傾、跳躍與高帽子用，尺寸是 `lib.js` 的 `MARGIN`（以全部動作與裝備量測）。新增很大的動作或道具時要重新確認。泡泡的字不隨角色縮小，另外保留固定的空間（`BUBBLE`）。
- 新增表情、動作、裝備、配色只要改 JSON（見 `EXTENDING.md`），選單會自動出現；已打包的版本要重新打包。

## 打包

```powershell
cd apps/desktop-pet
npm run dist:win   # dist/ 內的 portable 與 setup（在 Windows 執行）
npm run dist:mac   # dist/ 內的 x64 與 arm64 dmg（只能在 macOS 執行）

cd ../vscode-pet
npm install
npm run package    # dist/doro-pet-<版本>.vsix
```

打包時會從 GitHub 下載 Electron（約 159 MB）。連不上時會一直等，改用已安裝的 Electron 產出免安裝資料夾 `dist/win-unpacked`（安裝檔離線時未測）：

```powershell
npx.cmd electron-builder --win dir --publish never -c.electronDist=node_modules/electron/dist
```

沒有 Mac 時：到 GitHub 的 Actions →「打包 macOS 桌寵」→ Run workflow。推送版本標籤時也會自動執行。流程在 Apple 晶片與 Intel 主機上各打包一次、檢查簽章並實際操作。登入 GitHub 後可在該次執行的頁面下載 `DoroPet-mac-arm64` 或 `DoroPet-mac-x64`；有步驟失敗就不要使用。

## 已知限制

- 沒有正式簽章，所以會有上面的系統提示，也沒有自動更新。
- 目前作用中的視窗若以系統管理員身分執行，Windows 不會把滑鼠移動轉給桌寵，嘟嚕暫時點不到；用系統匣操作即可。
- 獨占全螢幕的遊戲可能蓋住嘟嚕。
- 走路不會自己跨到另一個螢幕，要用拖的。
- macOS 未簽章版本的「登入時自動啟動」可能被系統拒絕；選單會顯示實際狀態。
- VS Code 的 webview 只能待在自己的區塊內，嘟嚕不會走到程式碼上面。側邊欄收合時會暫停，打開後恢復造型。
