# 開發進度

功能、待辦、路線圖與實機驗證的**唯一來源**，直接改這份。自動測試的結果由 `tools/test.mjs` 寫進 `tests/results.json`，不要手動改。想看圖就執行 `node tools/dashboard.mjs`，會從這份文件與程式碼產生總覽頁，用瀏覽器開啟。

- 狀態：已實作、開發中、已規劃、待確認、受阻、暫緩。完成的待辦直接刪掉，經過看 [CHANGELOG.md](../CHANGELOG.md) 與 `git log`；編號不重複使用。
- 「已實作」不等於「已驗收」，驗證到哪裡看「驗證」欄與「實機驗證」。
- 優先序（高、中、低）是開發者的建議，由使用者決定。沒有決定的日期不要寫。

## 功能

| 編號 | 功能 | 模組 | 狀態 | 驗證 |
|---|---|---|---|---|
| F-01 | 角色：表情、動作、裝備、配色（2D 與 3D） | `character/`、`packages/core`、`packages/renderer-2d`、`packages/renderer-3d` | 已實作 | 穩定 |
| F-02 | 工作室、圖鑑、看板 | `apps/studio`、`apps/gallery`、`apps/kiosk` | 已實作 | 穩定 |
| F-03 | 嵌入網站的寵物 | `apps/embed` | 已實作 | 在 Edge 測過 |
| F-04 | 網站小幫手（介面 v1）：走動指引、縮放、換裝、餵食、丟球、深色說話框 | `apps/embed` | 已實作 | 在 Edge 與 Firefox 測過；還沒接到真的網站，見 B-01、B-02 |
| F-05 | 代辦：一句話拆成多件、期限、提醒、重複、下班回顧 | `features/todo`、`packages/assistant` | 已實作 | Windows 實際使用過 |
| F-06 | 筆記 | `features/notes` | 已實作 | Windows 實際使用過 |
| F-07 | 專注計時 | `features/focus` | 已實作 | Windows 實際使用過 |
| F-08 | Outlook 行事曆（唯讀） | `features/calendar`、`apps/desktop-pet` | 已實作 | 以真實的 Outlook 測過，只限傳統版 |
| F-09 | Google 行事曆（唯讀） | `features/calendar`、`apps/desktop-pet` | 已實作 | 只用公開行事曆與測試資料驗證，見 B-03 |
| F-10 | 互動：摸頭、餵食、跟著滑鼠走、丟球 | `apps/desktop-pet`、`packages/core` | 已實作 | 以模擬的滑鼠在三個螢幕測過 |
| F-11 | Windows 桌寵 | `apps/desktop-pet` | 已實作 | 免安裝版測過；安裝版見 B-04 |
| F-12 | macOS 桌寵 | `apps/desktop-pet` | 已實作 | 只在 GitHub 的 Mac 主機上自動測過，見 B-05 |
| F-13 | VS Code 桌寵 | `apps/vscode-pet` | 已實作 | Windows 上實際安裝測過 |
| F-14 | 聽懂一句話（OpenAI 相容的模型，斷網也能記） | `packages/assistant` | 已實作 | Gemini 免費額度在 0.10.2 測 39 句全對、約 3 秒；本機模型見 B-10 |
| F-15 | 帶道具的動作：打字、寫字、四種騎車；會自己做，可以關掉 | `character/packs`、`packages/core`、`packages/renderer-2d`、`packages/renderer-3d` | 已實作 | 以截圖看過各種身形、左右方向與桌寵最小最大尺寸；自己騎車以真的桌寵測過轉身、邊緣與輪速，還沒有長時間使用過 |

## 待辦

| 編號 | 類型 | 優先 | 狀態 | 內容 | 影響範圍 | 驗收條件 |
|---|---|---|---|---|---|---|
| B-01 | 待確認 | 高 | 待確認 | 小幫手的使用範圍：LICENSE 不允許商用與對外架設，放進任何營運中的網站前，要先由著作權人書面同意 | F-04、LICENSE | 著作權人決定並寫進授權 |
| B-02 | 測試 | 中 | 開發中 | 小幫手在實體手機、真的 Safari、報讀軟體上測試。手機用[檢查頁](../apps/embed/phone-check.html)；Firefox 已測完 | F-04 | 各平台能點擊、指路、關閉，結果記到下面的「實機驗證」 |
| B-03 | 測試 | 中 | 已規劃 | 用真正的 Google 私人 iCal 網址測試（要使用者自己的網址，不可寫進檔案） | F-09 | 今天的會議與空檔回答正確 |
| B-04 | 測試 | 中 | 已規劃 | Windows 安裝版實際安裝、更新與移除 | F-11 | 三個動作都正常，個人資料還在 |
| B-05 | 測試 | 中 | 暫緩 | 在真的 Mac 上確認，清單在 [DESKTOP-PET.md](DESKTOP-PET.md) 的「macOS」。使用者說要做時才開始 | F-12 | 清單逐項通過 |
| B-06 | Bug | 中 | 已規劃 | `smoke:bubble` 偶爾隨機失敗一兩種，查出原因 | 測試 | 連續 10 次都通過 |
| B-07 | Bug | 低 | 已規劃 | `smoke:assistant` 在快到午夜時失敗，查出原因 | 測試，可能包含 F-05 | 23:58 執行會通過 |
| B-08 | Bug | 低 | 待確認 | 大視窗曾超過 15 秒沒有回應（0.4，只出現一次） | F-05 | 能重現後再定 |
| B-09 | Bug | 低 | 待確認 | 「我明天下午有空嗎」曾沒有直接回答而去問模型（0.8.0，只出現一次） | F-08、F-14 | 能重現後再定 |
| B-10 | 改善 | 低 | 已規劃 | 本機的 `qwen2.5:14b`（12 GB 顯示卡）對 95%，但放不進顯示卡，每句約 30 秒；試試縮小對話空間或改用 `gemma-4-12B` | F-14 | 理解測試全對，每句 5 秒內 |
| B-11 | 技術債 | 低 | 受阻 | `package.json` 的 `overrides` 用來換掉 electron-builder 26.18.0 底下有弱點的 minimatch、semver、tar。等它出了修好的版本後拿掉；Mac 打包還沒測 | 打包 | 拿掉後沒有已知弱點，Windows 與 Mac 都能打包 |
| B-12 | 技術債 | 低 | 已規劃 | `index.html` 與 `character/doro/character.json` 仍寫「原創」，與 README 的說法不同，下次改介面或角色資料時一併處理 | F-01 | 三處說法一致 |
| B-13 | 待確認 | 中 | 待確認 | 英文名 Doro 與《NIKKE》的 DORO 同名，商用或做周邊前要處理，見 [查證](../artifacts/doro/name-check.md) | 名稱、網址 | 使用者決定 |
| B-14 | 待確認 | 低 | 待確認 | 授權目前是「保留所有權利」，是否改為開源或雙重授權 | [LICENSE](../LICENSE) | 使用者決定 |
| B-15 | 待確認 | 低 | 待確認 | 公開的聯絡信箱：目前用 GitHub Issues。改用信箱時 `tools/check-private.sh` 也要放行那個地址 | README、SECURITY | 使用者決定 |
| B-16 | 改善 | 中 | 開發中 | 收集實際使用的回饋 | 全部 | 持續進行 |
| B-17 | 新功能 | 低 | 待確認 | 每兩週、每年的重複 | F-05 | 規劃時再定 |
| B-18 | 新功能 | 低 | 待確認 | 多個 Google 日曆 | F-09 | 規劃時再定 |
| B-19 | 新功能 | 低 | 待確認 | 由嘟嚕新增會議（要改用正式授權） | F-08、F-09 | 規劃時再定 |
| B-20 | 新功能 | 低 | 待確認 | 手機同步 | F-05、F-06 | 規劃時再定 |

## 路線圖

已發布的版本看 [CHANGELOG.md](../CHANGELOG.md)。下一版的範圍等使用者決定，建議先做 B-02 與 B-04。

| 階段 | 內容 | 先決條件 | 狀態 |
|---|---|---|---|
| 下一版 | B-02、B-04（建議） | 使用者決定範圍 | 待確認 |
| 小幫手放進真的網站 | B-01、B-02 | 著作權人書面同意 | 受阻 |
| macOS 真機確認 | B-05 | 使用者說開始，且有 Mac | 暫緩 |
| 之後的想法 | B-17、B-18、B-19、B-20 | 使用回饋 | 待確認 |

## 實機驗證

自動測試以外、靠人或別的平台確認的部分。結果只用 PASS、FAIL、PARTIAL、NOT TESTED；沒有實際做過就是 NOT TESTED。

| 環境 | 範圍 | 結果 | 說明 |
|---|---|---|---|
| Windows 11 x64，免安裝版 | F-11 | PASS | 已實際執行測試 |
| Windows 11 x64，安裝版 | F-11 | PARTIAL | 能產出，沒有實際安裝過 |
| macOS，Apple 晶片（GitHub 主機） | F-12 | PARTIAL | 0.10 的開發版與打包版自動測過；沒有在真的 Mac 上用過 |
| macOS，Intel（GitHub 主機） | F-12 | PARTIAL | 同上，且 3D、互動、泡泡沒有測 |
| VS Code 1.151（Windows） | F-13 | PASS | 其他系統與較舊版本沒有測 |
| Outlook 傳統版 | F-08 | PASS | 新版 Outlook 不支援 |
| Google 私人 iCal 網址 | F-09 | NOT TESTED | 見 B-03 |
| 小幫手在 Edge | F-04 | PASS | 自動測試 |
| 小幫手在 Firefox 162（Windows） | F-04 | PASS | 和 Edge 同一套測試，加上模擬的手機尺寸 |
| 小幫手在 Safari | F-04 | PARTIAL | 只用 Safari 的核心 WebKit 在 Windows 上跑過同一套測試，不是真的 Safari；觸控拖曳是模擬的 |
| 小幫手在實體手機、報讀軟體 | F-04 | NOT TESTED | 模擬的 360×640、320×568 觸控在 Edge、Firefox、WebKit 都通過；真的手機見 B-02 |
| 效能 | F-01 | NOT TESTED | 有量測頁 `tests/visual/perf.html`，沒有訂標準 |

## 外部系統

| 系統 | 由誰連接 | 傳什麼 |
|---|---|---|
| 語言模型（OpenAI 相容，使用者自己設定） | `packages/assistant` | 送出：說的話與目前的代辦；收回：建議的指令，由功能檢查後才執行。會議內容不送 |
| Outlook 傳統版 | `apps/desktop-pet` | 只讀取會議 |
| Google 行事曆（iCal 網址） | `apps/desktop-pet` | 只讀取會議 |
| 放小幫手的網站 | `apps/embed` | 網站呼叫介面 v1；小幫手不連其他網站 |
| GitHub Pages、Actions | 整個 repo | 公開展示頁；檢查個資與文件；手動的 Mac 測試 |
