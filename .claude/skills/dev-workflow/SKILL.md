---
name: dev-workflow
description: How to run development on this project - take in a request, bug or idea, update the backlog and roadmap, choose and run tests without slowing the computer (Eco mode), refresh the dashboard, release a version. Use for any code change, bug fix, planning, testing, release, or "what is the status / what is next" question.
---

# 開發流程

已有的規則不在這裡重複：架構看 `CLAUDE.md`，怎麼改、踩過的坑、發布步驟看 `docs/HANDOVER.md`，公開規範看 `CONTRIBUTING.md`，角色內容用 `avatar-content` skill。

## 一件工作

1. 讀 `docs/STATUS.md` 找到相關的編號；新需求、Bug、技術債先加一列（下一個沒用過的編號，寫影響範圍與驗收條件）。
2. 新功能或重大架構調整：先評估與規劃（`docs/plans/`），寫必要性、替代方案、影響範圍、怎麼退回，使用者同意才開始。小修正直接做。
3. 只改相關的部分，不順手重構。
4. 測試：`node tools/test.mjs changed`。
5. 更新 `docs/STATUS.md`：完成的待辦刪掉，功能的狀態與驗證照實寫。行為有變的說明文件一起改。
6. `node tools/dashboard.mjs`，然後 commit。發布版本時照 `docs/HANDOVER.md`。
7. 回報：完成事項、重要變更、測試結果（含沒跑的）、限制或風險、待確認、下一步。精簡。

## 測試

- `node tools/test.mjs` 列出每組測試、何時要跑、上次結果；檔案變了會顯示「要重測」。`changed` 只跑需要的，也可以指名（`unit web`），發布前用 `all`。
- 結果由工具記錄，不要手動改 `tests/results.json`，也不要把沒跑的寫成通過。
- 失敗時先看電腦是不是很忙：畫面與走位的測試靠時間，負載高會逾時。單獨重跑那一組（瀏覽器測試用 `ONLY=<組>`），通過才算是負載造成的。
- 新的測試加進 `tests/suites.json`。

## 資源

使用者會同時用電腦做別的事。預設 Eco，除非使用者指定。

| 模式 | 同時開的瀏覽器 | 優先權 | 電腦忙的時候 |
|---|---|---|---|
| `eco`（預設） | 2 | 低 | 等一分鐘，還是忙就不跑，並說明 |
| `balanced` | 最多 3 | 低 | 同上，標準較寬 |
| `performance` | 處理器執行緒的一半 | 一般 | 照跑 |

- 用 `--mode` 或環境變數 `DORO_MODE` 切換。只影響開發工具，產品不讀這個設定。
- 高負載的（打包、`tests/visual/run-visual.ps1 -Parallel`、`model-eval.mjs` 完整三輪）：先說明用量與時間，不知道就說不知道；沒有必要就留到發布時。
- 重的工作一次做一件，不要同時開多個 agent 跑測試。已通過又沒改到的不要重跑。
- 使用者的磁碟空間不多：測完就刪掉自己產生的暫存（打包版、瀏覽器設定檔、原始碼副本），只留還會用到的。`tools/test.mjs` 會自己清；直接執行單一測試或手動打包時要自己清。別的專案的暫存先問。
- 只結束自己啟動的程序。使用者的嘟嚕、別的專案的程序、系統設定都不要動。
