# 協作與公開規範

這個 repo 是公開的。推上來的每個檔案、每個舊版本、commit 訊息、作者信箱與 Actions 紀錄，任何人都看得到，而且**刪掉之後仍留在歷史裡**。

## 不可以上傳

| 種類 | 例子 | 改用 |
|---|---|---|
| 個人資料 | 本名、電話、私人或公司信箱、地址、照片 | 筆名；`me@example.com` |
| 帳號與金鑰 | 密碼、API 金鑰、token、`.env`、憑證檔 | 在程式的設定畫面輸入，不寫進檔案 |
| 行事曆網址 | Google「iCal 格式的私人網址」 | `https://example.com/basic.ics` |
| 內部環境 | 內網 IP、主機名稱、`C:\Users\<帳號>` 路徑 | `192.0.2.1`、`http://<主機>:<埠>/v1`、相對路徑 |
| 真實內容 | 真的代辦、筆記、會議、公司或客戶名稱、對話紀錄 | 虛構的例子（王經理、林小姐） |
| 截圖 | 拍到桌面、其他視窗、檔名、通知、帳號 | 只截嘟嚕的視窗，並用測試資料 |
| 別人的作品 | 既有角色的名稱、圖像、台詞，未授權的字型或素材 | 原創內容 |

嘟嚕的個人資料存在系統的使用者資料夾（`%APPDATA%\Doro Pet`），不在 repo 裡，請不要複製進來。

## 第一次使用這個 repo

```powershell
git config core.hooksPath .githooks
git config user.email "<GitHub 提供的 noreply 信箱>"
```

- 信箱在 GitHub → Settings → Emails。勾選「Keep my email addresses private」與「Block command line pushes that expose my email」。
- 自己的私人字詞（公司名、本名、客戶名）一行一個寫進 `.git/info/private-words`。這個檔案只在你的電腦上，不會上傳。

之後每次 commit 都會自動檢查，發現問題就停止。GitHub 上也會再檢查一次。

## 分支與版本

- 只有一個長期分支 `main`，保持隨時可以執行。小修改直接在 `main` 做。
- 較大或還不確定的改動開短期分支（`feature/<名稱>`、`fix/<名稱>`），測試通過後併回 `main` 並刪除分支。
- 每個版本更新 `CHANGELOG.md`、`apps/desktop-pet/package.json`，並加上 `vX.Y.Z` 標籤。

## 自己檢查

```powershell
git diff --cached                        # 先用眼睛看一遍
sh tools/check-private.sh                # 目前的檔案
sh tools/check-private.sh --history      # 所有歷史；公開之前跑一次
```

`sh` 隨 Git for Windows 安裝；PowerShell 找不到時改用 Git Bash。工具只認得固定格式（信箱、手機、內網 IP、金鑰、路徑）與你列的字詞，**看不懂圖片，也認不出沒列出的人名**，不能取代人工檢查。

## 不小心上傳了

1. 金鑰、密碼、私人網址：**立刻作廢或重設**。只刪檔案沒有用。
2. 通知維護者，不要在公開的 issue 裡貼出內容。
3. 由維護者改寫歷史，並請 GitHub Support 清除快取。已被別人複製的內容無法收回。

## 授權

嘟嚕的設計與開發為 YCKAO & Ellie，保留所有權利，見 [LICENSE](LICENSE)。提出修改前請先開 issue 討論；送出即表示內容是你自己的，並同意 YCKAO & Ellie 在本專案使用。
