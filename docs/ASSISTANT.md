# 助理與代辦

嘟嚕可以把白話整理成代辦。這一塊與角色美術分開，可以各自修改。

## 使用

平常不需要打開大視窗：

| 想做什麼 | 怎麼做 |
|---|---|
| 看今天有幾件 | 嘟嚕頭上的紅色數字（今天到期、逾期、提醒已響） |
| 看接下來要做什麼 | 滑鼠停在嘟嚕身上不到一秒，牠會說出最重要的三件。每天第一次使用電腦時也會主動說一次 |
| 記一件事、勾選、延後提醒 | 點嘟嚕，或在任何程式按 `Ctrl+Alt+D`，跳出小卡。`Enter` 記下後可以馬上收起，嘟嚕會說結果 |
| 寫草稿或長文字 | 小卡的「筆記」：邊打邊自動存檔，`Enter` 是換行。可以一鍵複製，或「整理成代辦」 |
| 分類、拖曳排序、改期限、設定 | 小卡右上角「全部與設定」，或右鍵選單「整理代辦與設定…」。按 `Esc` 或「收成小卡」回到小卡 |

- 小卡點旁邊或按 `Esc` 就收起。Windows 可按 `Win+H` 用語音輸入。
- 快捷鍵可以在設定裡換或關掉。
- 筆記不會送給模型，按「整理成代辦」時才會。

用平常說話的方式輸入就可以：

| 你說 | 結果 |
|---|---|
| 明天下午三點跟林小姐開會，前一小時提醒我，還有要買貓砂 | 記成兩件，分好專案、期限與提醒 |
| 報價改到禮拜五，然後很急 | 修改那一件 |
| 牛奶買好了／首頁的圖不用換了 | 勾選完成／刪除 |
| （牛奶已勾完成）晚上七點提醒我買牛奶 | 另外記一件新的並設好提醒；已完成的那件不動，回顧時仍算完成 |
| 我目前有哪些代辦？／跟王經理有關的有哪些？ | 從存檔列出，不靠模型記憶 |
| 幫我排一下優先順序 | 重排並說明理由 |

在大視窗也可以全部用滑鼠操作：勾選、點標題改名、點專案名稱改名、`✎` 改期限／提醒／備註、`☆` 切換優先程度、拖曳 `⠿` 排序或換專案、複製一件或整頁。所有更動都能按「復原」。

**提醒**：時間到時跳系統通知，嘟嚕也會開口。桌寵沒開就不會提醒，會在下次啟動時補上。沒說時間的提醒預設早上 9 點。

**重複**：說「每天」「每個工作日」「每週一三五」「每月 5 號」就會記成重複的事，勾掉後自動排下一次。沒勾掉的到了下一次仍會提醒，漏掉好幾天也只提醒一次。每兩週、每年還不支援。

**下班回顧**：工作日 17:30 嘟嚕會說今天的狀況，點牠可以把沒做完的移到下個工作日。時間在設定裡改，清空就關閉。

## 行事曆

在「設定」連接，可以同時使用：

| 行事曆 | 做法 | 需要 |
|---|---|---|
| Outlook | 勾選「讀取這台電腦的 Outlook 行事曆」 | Windows、傳統版 Outlook，而且要開著 |
| Google | 勾選「讀取 Google 行事曆」，貼上「iCal 格式的私人網址」（電腦版 Google 行事曆 → 設定 → 點你的日曆 → 整合日曆） | 網路；公司帳號可能被管理員關閉。更新可能延遲 |

讀不到時會用上次的資料並註明時間；沒有資料的行事曆會說明沒有包含它。私人網址等於鑰匙：加密存在這台電腦，不會再顯示，取消勾選並儲存就會刪除。若外流，在 Google 行事曆同一頁按「重設」。

- 可以問：今天有哪些會議、跟某人的會議是什麼時候、某天或某個時間有沒有空、這週哪裡可以排兩小時。
- 只讀取。看得到過去 7 天到未來 60 天，自己的行事曆；別人分享的不算。
- 已取消與已婉拒的會議不列入。標示為「空閒」的不算忙碌；整天的行程會提醒但不擋空檔，標示為「外出」（請假、出差）的才擋。
- **從行事曆讀到的會議內容不會主動送給模型**：模型只聽懂你問哪一天、要多久。內容也只留在記憶體，不存檔。你自己打進對話、代辦，或按「整理成代辦」的筆記裡的會議資訊，仍會依下面「模型」的說明送出。
- 要接其他行事曆：用 `apps/desktop-pet/calendar-source.js` 的 `createSource()` 寫一個來源，仿照現有兩個接進 `assistant-host.js`（`calendarSources`、名稱、設定的儲存）與設定畫面 `panel.*`，新檔案加進 `package.json` 的 `build.files`。`features/calendar/` 不用改。

## 專注計時

小卡的代辦旁按 `▶`（25 分鐘），或說「我要專心寫報告 40 分鐘」。期間嘟嚕坐著不走動、不主動說話，頭上顯示剩餘分鐘；你設定的提醒仍會響。結束後自動計時休息 5 分鐘。

## 模型

任何有 OpenAI 相容 API 的服務都可以，在大視窗的「設定」填位址：

| 服務 | 位址 |
|---|---|
| vLLM、公司或家裡的伺服器 | `http://<主機>:<埠>/v1` |
| Ollama（本機） | `http://127.0.0.1:11434/v1` |
| LM Studio（本機） | `http://127.0.0.1:1234/v1` |
| Google Gemini（雲端，免費額度） | `https://generativelanguage.googleapis.com/v1beta/openai`，模型 `models/gemini-3.5-flash-lite`，金鑰在 Google AI Studio 申請 |
| Hermes Agent | 開啟 API server 後填 `http://127.0.0.1:8642/v1` 與它的金鑰（尚未實測；它自己也需要接一個模型，而且能執行終端機指令，單純整理代辦不需要用到它） |

沒有顯示卡的電腦可以用 Gemini 的免費額度。2026-12-29 實測 `gemini-3.5-flash-lite`：39 句全對，每句約 3 秒（前一次 38 句對 37 句，沒過的那句是伺服器太忙）。取捨：

- **免費額度送出的內容會被 Google 用來改進產品**（歐盟、英國、瑞士除外），代辦有公司或客戶的事就不適合。
- 額度依專案而定，以 AI Studio 的「Rate limit」頁面為準。網路上的回報是 Flash-Lite 每天約 500 次、Flash 只有約 20 次，所以選 Flash-Lite。
- 雲端偶爾回「太忙」（HTTP 502、503、504），桌寵會等兩秒再問一次，仍然失敗才照原文記下。

- 送給模型的內容：你說的話、最近三次對話、未完成的代辦（最多 80 件）、最近 8 件已完成的、專案名稱與專注計時的狀態；按「整理成代辦」時還有那則筆記。程式只送到你設定的位址；之後如何保存、轉送或使用，取決於該服務的設定與條款。
- 伺服器網址是 `http://` 時，內容在區域網路上沒有加密。
- 模型連不上時，新的事會照原文記到「未分類」，並說明沒有連到哪個位址。要刪除、改期、排序等看得出是修改的話不會處理；其他的話一律先記下來，所以「牛奶買好了」會成為新的一件（可以復原）。清單、提醒與說得出日期的行事曆問題不受影響。

換模型後，用這個確認它聽得懂（三十多句日常說法，各跑 3 次）：

```powershell
node packages/assistant/test/model-eval.mjs http://<主機>:<埠>/v1
```

需要金鑰的服務，先把金鑰放進環境變數 `MODEL_API_KEY`（不會出現在指令或檔案裡）。免費服務每分鐘、每天的用量有限，可以用 `EVAL_ROUNDS=1`、`EVAL_PARALLEL=1` 只跑一輪、一次一句；被限速（HTTP 429）時腳本會自己等待再試：

```powershell
$s = Read-Host "金鑰" -AsSecureString; $env:MODEL_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
$env:EVAL_ROUNDS=1; $env:EVAL_PARALLEL=1; node packages/assistant/test/model-eval.mjs https://generativelanguage.googleapis.com/v1beta/openai models/gemini-3.5-flash-lite
```

## 資料位置

Windows 在 `%APPDATA%\Doro Pet\assistant\`，macOS 在 `~/Library/Application Support/Doro Pet/assistant/`：

- `todo.json`：代辦。檔案損壞時會改名成 `todo.json.broken-…` 保留，不會被覆蓋。
- `notes.json`：筆記。
- `focus.json`：專注計時紀錄。`state.json`：今天是否已報告與回顧過。
- `settings.json`：模型、行事曆與快捷鍵設定，金鑰與私人網址以系統帳號加密。

## 程式怎麼切分

```
packages/core、renderer-*、character/   嘟嚕本體（美術、動作）：不知道有代辦
packages/assistant/                     助理核心：聽懂一句話 → 交給功能。不知道嘟嚕，也不知道代辦
  assistant.js                            組合提示、檢查指令、分派
  openai-client.js                        連接模型；要換別種 API 只改這裡
  when.js                                 「下週三下午兩點」「每週一」→ 日期。由程式換算，不靠模型；各功能共用
features/todo/                          一個功能一個資料夾
  model.js                                資料與操作（手動與 AI 都走這裡）、復原
  feature.js                              給模型的工具說明與執行
  glance.js                               小卡裡的「現在該看的」；挑選規則是 model.js 的 focus()
  view.js、view.css                       大視窗的清單，只依賴傳進來的函式，可放進其他外殼
features/calendar/                      行事曆：model.js 算會議與空檔，不管資料從哪來
apps/desktop-pet/calendar-source.js     行事曆來源的共同部分：快取、合併、說明讀不到的原因
  calendar-outlook.js、calendar-ical.js   讀 Outlook、讀 iCal 網址（Google）
features/focus/                         專注計時
features/notes/                         筆記（純文字，自動存檔）
apps/desktop-pet/assistant-host.js      外殼：存檔、視窗、快捷鍵、通知、金鑰
apps/desktop-pet/card.*、panel.*        小卡、大視窗
```

規則：

1. 本體不出現代辦的字眼。功能只回報心情（`happy`、`cheer`、`confused`、`remind`、`tell`、`think` 正在想、`noted` 記好了）、要說的話與頭上的數字，由 `apps/desktop-pet/pet.js` 的 `MOODS` 決定表情和動作。
2. 功能之間不互相引用。
3. 模型只能提出指令，由功能檢查後執行；一句話的所有更動是一個復原步驟。回報給使用者的結果由程式產生。

## 新增一個功能

1. 建立 `features/<名稱>/feature.js`，回傳 `packages/assistant/assistant.js` 檔頭描述的物件（`id`、`name`、`guide`、`tools`、`context`、`run`，可選 `quick`、`offline`；不能給模型看的回答加上 `private: true`）。工具名稱用 `<id>.` 開頭。
2. 在 `apps/desktop-pet/assistant-host.js` 建立它，加進 `createAssistant({ features: [...] })`；畫面要用的資料加進同檔案的 `state()`。`apps/desktop-pet/` 新增的主程序檔案要列入 `package.json` 的 `build.files`，否則打包後會缺檔。
3. 需要畫面時，寫一個 `mount…()`：日常用的放小卡（`glance.js` → `card.js`），整理用的放大視窗（`view.js` → `panel.js`）。
4. 測試放在 `features/<名稱>/test/*.test.js`，`npm test` 會自動執行。把功能與幾句日常說法加進 `packages/assistant/test/model-eval.mjs`，否則真實模型評估不會測到它。
5. 寫進這份文件與 README（沒寫的話文件檢查會失敗）。

需要對外動作（寄信、改檔案）的功能，執行前應先讓使用者確認，因為那些無法復原。

## 測試

```powershell
cd apps/desktop-pet
npm test                    # 單元測試與文件檢查
npm run smoke:assistant     # 真的啟動桌寵操作一遍（用臨時資料，會跳一次提醒通知）
```
