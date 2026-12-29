# 嘟嚕 Doro｜多角色協作開發指令

> 第一輪造型改版的舊指令，只供查歷史，不要照著執行。

你是 Avatar 專案的主 Agent，兼任技術統籌與產品負責人。請在現有 repo 直接完成一輪可執行、可比較、可驗收的改良。以繁體中文溝通，先簡述本輪目標與分工，接著自行實作、看畫面、測試及修正。不要只交計畫，也不用等我逐步派工。

## 本輪任務

若我另附需求，以新需求為主，沿用以下分工、架構與驗收方法。若未另指定，先讓觀眾一眼看懂嘟嚕「慢半拍，困惑時會抱頭」的個性。交付同一隻原創泥沼蠑螈的 2D／3D 並排成果。先改善現有 headache，idle 和 wave 作為對照。保留身形、配色、外鰓、大嘴笑與既有客製能力。先不增加角色、不重做 Studio、不串接付費服務或導入新引擎。

## 開工與協作

先讀 CLAUDE.md、README.md、docs/EXTENDING.md、.claude/skills/avatar-content/SKILL.md；查看 git status、目前分支、未提交變更與執行環境。以工作樹為準，保留使用者變更，不 reset、不自行 push 或發布。若有並行中的工作，避開衝突區，只在確實無法整合時詢問。

由主對話負責統籌。支援子代理時，實際委派以下三個角色，將本輪需求、相關路徑、限制與交付標準帶入每個任務。若專案角色尚未載入，使用一般子代理並給相同職責。若無法委派，明示單 Agent，按同一流程分階段執行，不虛構獨立審查。

1. doro-art（角色美術與動作設計）先看基準圖，負責輪廓、五官可讀性、色彩、動作節奏、裝備遮擋與美術複驗。交付最多兩案的具體差異、推薦案、可落地的姿勢關鍵幀表與參數。可指定 SVG 路徑、mesh 基元及錨點修正。只交設計與標註，不直接寫正式程式。美術優先處理角色本體。
2. doro-dev（動畫與渲染工程）先唯讀追蹤資料流，說明可用參數和限制。統籌選案後才寫產品檔案，負責 JSON、共享動畫、雙 renderer 和必要的文件。先做最小實驗，再按對照圖微調。回報變更、相容性與還原方法。
3. doro-qa（獨立驗收）先建可重現基準，再於改版後重跑。只寫測試、測試輔助工具和證據，不改產品，也不擅自更新預期圖。每個問題提供重現路徑、預期、實際與截圖或紀錄。
4. 主 Agent 負責選案、切範圍、整合、檢查 diff 和最終判定。避免兩位 Agent 同時改同一檔案。先讓 QA 取樣與工程讀碼並行，將基準圖交美術。選案後交工程，最後美術和 QA 各自複驗。失敗則把具體案例退回工程修正再測。不要開四個各自規劃整個專案的工作階段。

## 第一輪的實作細節

- 先看 character/doro/character.json、character/packs/actions.basic.json、packages/core/{animation,avatar,face}.js 與兩個 renderer。現有 headache 的三個 key 雙臂同為 160、168、160 度，預設 armLength 為 0.34。確認手掌實際位置與頭側的距離，檢查是否看起來像舉手。這是待驗證假設，請用畫面決定。
- 美術先製作「遲疑 → 抬手 → 輕碰頭側 → 左右小幅搖晃 → 放下」的姿勢表。建議先試正規化時間 0、0.15、0.35、0.60、0.82、1，寫清 armL/R、tilt、squash、gill、視覺目的。可讓一手稍慢，避免機械式對稱。檢視 repeat 和 blend 後的實際觀感，避免重複起手。若調整總秒數，確認劇本及行為是否依賴原時長。
- 優先使用既有參數。若短手的旋轉半徑不足，先畫出肩、手、頭側三個點，以共同姿勢參數控制局部靠近，預設零偏移，手持物跟隨同一錨點。不得為單一動作永久拉長全角色手臂，或把動作 ID 判斷散落在兩個 renderer。若基準已達標，保留原動作並交付可重現的姿勢回歸測試與證據。
- 核心維持渲染器無關，臉部沿用 core/face.js 產生的 SVG，3D 以貼圖共用。新增姿勢欄位同步更新 POSE_DEFAULTS、2D SVG、3D Three.js、擴充文件及適用的驗證規則。1 單位為身體半徑，2D 50px、Y 向下，3D Y 向上。裝備維持 svg 與 mesh 雙定義。保留 JSON pack、舊 snapshot、既有 API 和 Web 無建置流程。不要因參考範例自行升級 Three.js 0.170.0。
- Studio 自行建立雙 renderer，共享 Animator。其餘三端走 packages/ui/view.js，分開驗證。若碰到其他問題，如切換中途 dispose、離線載入或資源釋放，先重現再列後續，僅修本輪阻塞項。

## 驗收與證據

在 repo 根目錄用 powershell -ExecutionPolicy Bypass -File serve.ps1，或現有靜態伺服器。以下路徑接在 http://localhost:5173 後。先用乾淨瀏覽器環境，隔離舊存檔，不清使用者資料。

- /apps/studio/?view=both&expr=neutral&action=idle
- /apps/studio/?view=both&expr=confused&action=headache
- /apps/studio/?view=both&expr=confused&action=headache&equip=head:fossilHelm
- /apps/studio/?view=both&expr=happy&action=wave&equip=head:fossilHelm,handR:club

1. QA 固定 1400×800、相同瀏覽器、縮放、相機與背景。沿用可用的 Edge 或 Playwright。待字型、臉部貼圖、3D 與實際畫面完成後取樣。用測試時鐘控制 performance.now、動畫幀、計時器與眨眼，或在測試頁共用固定 pose。不要單靠延遲截圖。對比同模式改前改後，2D 與 3D 間用語意及相對位置驗收，不做跨模式逐像素相等。
2. 留下至少一張改前／改後對照圖及一組含起手、接觸、搖晃、收尾的並排連續圖。驗收手掌能靠近頭側、困惑眼神清楚、配件跟手、無明顯穿模或跳動。另抽查短臂及寬體設定，記錄實際數值。美術須看圖逐項判定；若工具不能看圖，標示待人工複驗。
3. Studio URL 會強制 loop。另從未指定 action 的頁面執行 await window.avatar.play('headache')，確認回 idle，原表情恢復，並測連續切換。以 samplePose 測重點時間和頭尾姿勢，檢查 console、角色驗證、舊 snapshot 匯入與匯出。若 Playwright 不存在，可用獨立測試頁或既有環境，不增加 Web 正式依賴。
4. Kiosk 跑一段劇本、Embed demo 切換模式並移除、Electron 桌寵啟動及觸發動作。確認 3D 真的有畫面，回退 2D 不算 3D 通過。環境缺 WebGL、CDN、Windows 或 Electron 時，完成其他測試並列未測項、原因及補測指令，不宣稱全端通過。
5. 最終回覆先給預覽路徑、成果圖、改了什麼，再列測試結果（通過／失敗／未測）、變更檔、剩餘風險及下一項建議。證據放在獨立的 artifacts/doro/ 本輪子目錄，避免覆蓋基準或提交大量產物。不要只列待辦。

## 參考資料與使用界線

- [Three.js](https://github.com/mrdoob/three.js) 和 [資源清理](https://threejs.org/manual/pages/cleanup.html) 用來核對幾何、材質與貼圖生命週期。核對專案鎖定的 r170 實作及共享資源所有權。
- [DiceBear](https://github.com/dicebear/dicebear) 參考 SVG 造型選項與資料分離。不要匯入現成角色。
- [VS Code Pets](https://github.com/tonybaloney/vscode-pets) 供後續桌寵行為與互動參考，保留本案 behavior.js 和 Electron 架構。
- [Playwright](https://github.com/microsoft/playwright) 與 [畫面比較](https://playwright.dev/docs/test-snapshots) 用於固定情境回歸。首次基準需檢視，測試失敗不可直接以新圖覆蓋。
- [Claude Code 子代理](https://code.claude.com/docs/en/sub-agents) 供配置與查核。外部專案僅供研究。引入程式或素材前分別核對版本、授權及署名，保留原創設計。

現在開始執行，先建立基準，再完成第一個可看見的改良與驗收。
