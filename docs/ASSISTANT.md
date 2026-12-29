# 助理與代辦

嘟嚕可以把白話整理成代辦。這一塊與角色美術分開，可以各自修改。

## 使用

- 點嘟嚕一下，或從右鍵／系統匣選單選「代辦清單…」，打開代辦視窗。
- 在下方用平常說話的方式輸入。Windows 可按 `Win+H` 用語音輸入。

| 你說 | 結果 |
|---|---|
| 明天下午三點跟林小姐開會，前一小時提醒我，還有要買貓砂 | 記成兩件，分好專案、期限與提醒 |
| 報價改到禮拜五，然後很急 | 修改那一件 |
| 牛奶買好了／首頁的圖不用換了 | 勾選完成／刪除 |
| 我目前有哪些代辦？／跟王經理有關的有哪些？ | 從存檔列出，不靠模型記憶 |
| 幫我排一下優先順序 | 重排並說明理由 |

也可以全部用滑鼠操作：勾選、點標題改名、點專案名稱改名、`✎` 改期限／提醒／備註、`☆` 切換優先程度、拖曳 `⠿` 排序或換專案、複製一件或整頁。所有更動都能按「復原」。

**提醒**：時間到時跳系統通知，嘟嚕也會開口。桌寵沒開就不會提醒，會在下次啟動時補上。沒說時間的提醒預設早上 9 點。目前不支援每天、每週重複的提醒。

## 模型

任何有 OpenAI 相容 API 的服務都可以，在代辦視窗的「模型設定」填位址：

| 服務 | 位址 |
|---|---|
| vLLM、公司或家裡的伺服器 | `http://<主機>:<埠>/v1` |
| Ollama（本機） | `http://127.0.0.1:11434/v1` |
| LM Studio（本機） | `http://127.0.0.1:1234/v1` |
| Hermes Agent | 開啟 API server 後填 `http://127.0.0.1:8642/v1` 與它的金鑰（尚未實測；它自己也需要接一個模型，而且能執行終端機指令，單純整理代辦不需要用到它） |

- 送給模型的內容：你說的話、最近三次對話、未完成的代辦（最多 80 件）與最近 8 件已完成的。不會送到其他地方。
- 伺服器網址是 `http://` 時，內容在區域網路上沒有加密。
- 模型連不上時，新的事會照原文記到「未分類」，修改類的話不會亂猜。清單與提醒不受影響。

換模型後，用這個確認它聽得懂（23 句日常說法，各跑 3 次）：

```powershell
node features/todo/test/model-eval.mjs http://<主機>:<埠>/v1
```

## 資料位置

Windows 在 `%APPDATA%\Doro Pet\assistant\`，macOS 在 `~/Library/Application Support/Doro Pet/assistant/`：

- `todo.json`：代辦。檔案損壞時會改名成 `todo.json.broken-…` 保留，不會被覆蓋。
- `settings.json`：模型設定，金鑰以系統帳號加密。

## 程式怎麼切分

```
packages/core、renderer-*、character/   嘟嚕本體（美術、動作）：不知道有代辦
packages/assistant/                     助理核心：聽懂一句話 → 交給功能。不知道嘟嚕，也不知道代辦
  assistant.js                            組合提示、檢查指令、分派
  openai-client.js                        連接模型；要換別種 API 只改這裡
features/todo/                          一個功能一個資料夾
  model.js                                資料與操作（手動與 AI 都走這裡）、復原
  when.js                                 「下週三下午兩點」→ 日期。由程式換算，不靠模型
  feature.js                              給模型的工具說明與執行
  view.js、view.css                       畫面，只依賴傳進來的函式，可放進其他外殼
apps/desktop-pet/assistant-host.js      外殼：存檔、視窗、通知、金鑰
```

規則：

1. 本體不出現代辦的字眼。功能只回報心情（`happy`、`cheer`、`confused`、`remind`），由 `apps/desktop-pet/pet.js` 的 `MOODS` 決定表情和動作。
2. 功能之間不互相引用。
3. 模型只能提出指令，由功能檢查後執行；一句話的所有更動是一個復原步驟。回報給使用者的結果由程式產生。

## 新增一個功能

1. 建立 `features/<名稱>/feature.js`，回傳 `packages/assistant/assistant.js` 檔頭描述的物件（`id`、`name`、`guide`、`tools`、`context`、`run`，可選 `quick`、`offline`）。工具名稱用 `<id>.` 開頭。
2. 在 `apps/desktop-pet/assistant-host.js` 建立它，加進 `createAssistant({ features: [...] })`。
3. 需要畫面時，仿照 `view.js` 寫一個 `mount…()`，放進 `panel.js`。
4. 測試放在 `features/<名稱>/test/`，並加進 `apps/desktop-pet/package.json` 的 `test`。

需要對外動作（寄信、改檔案）的功能，執行前應先讓使用者確認，因為那些無法復原。

## 測試

```powershell
cd apps/desktop-pet
npm test                    # 時間解析、代辦操作、助理流程
npm run smoke:assistant     # 真的啟動桌寵操作一遍（用臨時資料，會跳一次提醒通知）
```
