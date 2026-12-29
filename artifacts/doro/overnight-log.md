# 夜間工作單(2026-12-29,使用者睡覺中,做到早上 9 點)

使用者原話:「請你好好地打磨,並且把該有的功能都實踐出來,3D的部分感覺還有很多可以優化的。…若5hr的用量快結束,就請等到更新後再繼續(必須繼續,至少到今天早上9點前都不能停下來)」
已定案:預設裸腳、泥巴鞋選配、天空藍鰓檸檬黃、三組配色、目前頭身比例與眼睛。

## 流程
Dev 在副本 scratchpad\next 實作 → 統籌看實圖與合併 → 美術、QA 複驗 → 修正。每次合併前備份起點。
界線:使用者已授權「該commit就commit」(分支 doro-redesign,每個驗證過的階段一次);「該push也要push」(只推 doro-redesign,不推 main、不強制推送);不發布、不安裝到系統、不動使用者的 VS Code 與 Edge、Three.js 0.170.0 不升級、不大重構、造型原創。

## 工作
- [x] A. 第二輪複驗通過;跳躍 3D 切頭為必修,已交 Dev 1
- [x] B. 裸腳等精緻化:QA 通過,已 commit+push;剩餘小項(存檔混色、加寬體型頭盔、背帶、腳肚交界)交 Dev 1
- [x] C. 桌寵:Windows portable、setup、vsix 已用定案外觀打包(apps/desktop-pet/dist,不進 git);macOS 未打包未測,workflow 要先進 main 才能觸發且用 Actions 額度,交使用者決定
- [x] D. 3D 精緻化三批完成,QA round7 通過;背斑預設關,待使用者選
- [x] E. 合併後五套測試、美術與 QA 複驗完成
- [x] F. 桌寵長時間執行:GPU 記憶體已修(2D 約 125MB、3D 約 193MB,閒置會釋放);修正後只跑過開發版 18 分鐘,打包後再驗
- [x] G. QA round8 完成:小尺寸、三色×16 件裝備、17 動作與 30 種互切;必修 2 項(3D 桌寵看板被切、半空換動作跳位)交 Dev 1
- [x] H. 早上 9 點總結已交;待使用者決定:英文名撞名、背面圓斑、macOS 打包與簽章、合併 main、「淡黃色」解讀、三個暫存資料夾

## 紀錄
- 00:55 建立。QA、Dev 1、Dev 2、美術同時進行中。
- 00:58 第二輪成果 commit 到 doro-redesign。測試檔與對照圖等 QA 收工後再 commit。
- 01:0x 美術 3D 方案完成並核定;使用者授權 push。
- 01:02 第三輪看過實圖通過,Dev 1 開始 3D 第一批(起點 next-base4)。
- 01:10 commit d6f8c96(測試與對照圖)並 push。第三輪合併到工作樹,等 QA。Dev 1 做 3D 第一批+切頭;Dev 2 做桌寵。
- 第三輪 QA 通過(headache 25/25、flows 16/16、accept 12/12,唯一 FAIL 為大寫鰓色存檔混色,低)。
- 01:25 Dev 2 桌寵交件,統籌看過截圖與擴充程式。Dev 1 第一批在跑最後測試。Node 等工具在 scratchpad\tools。
- 01:24 3D 第一批+桌寵合併到工作樹,README、EXTENDING 已更新。四個 agent 同時進行。通過後 commit+push。
- 01:26 美術複驗第一批:方向通過;牛奶白偏米灰、深底影子發光、尾根/鰓根接縫、sit/sleep 變扁需修,已交 Dev 1。第三批優先序改為 領結、皇冠、葉子、名牌,再做圍巾、墨鏡、雨傘;item 描邊 .028→.034。
- 01:3x–03:00 5 小時用量用完,三個 agent 中斷(工作都有保存)。
- 03:17 定時喚醒接續成功,QA、Dev 1、Dev 2 均已續行;下次額度重置約 08:00,已要求節省用量、分段交件。
- 03:21 Dev 1 第二批第 1 段(牛奶白、影子顏色)在 scratchpad\deliver-1,看過 diff 與圖,待 QA round4 收工後合併;已請再乾淨一階。Dev 2 接 shadowColor。
- 03:24 QA round4 通過,commit+push;剩餘問題 10 項分派 Dev 1、Dev 2。
- 03:35 看過第二批圖:牛奶白已乾淨、尾根無硬邊、視線與彈簧分格正常。Dev 2 接視線跟隨。最終打包等第二批合併。
- 03:47 檢查:確認 Dev 1、Dev 2 狀態。
- 03:50 第二批(deliver-2,13 檔)合併到工作樹,QA round5 驗收中。Dev 1 開始第三批(起點 next-base6)。
- 03:51 美術通過第二批;裝備要求已轉 Dev 1(第三批分段交件)。QA round5、Dev 2 長測進行中。
- 04:06 第三批 A+B(12 件裝備)交件 scratchpad\deliver-3(6 檔),統籌看圖通過;待 QA round5 收工、第二批 commit 後合併。Dev 1 續做 C–F。
- 04:07 美術通過裝備(5 件小修已交 Dev 1,草帽紅帶改色)。查證英文名 Doro 與 NIKKE 官方角色撞名,待使用者決定。
- 04:09 QA round5:3D 省電迴圈重複(高)已修並重測通過;第二批 commit+push。遠處視線判定、kiosk 看板 7px 交 Dev 1。接著合併 deliver-3。
- 04:10 第二批已 push(5ab9f72)。裝備 deliver-3 合併到工作樹,headache/flows 過,accept/frame 在背景跑(scratchpad\r6-*)。
- 桌寵長測:JS heap 正常,但 GPU 記憶體升到 2D 700MB/3D 940MB 且不釋放,Dev 2 隔離原因中(必修)。
- 04:12 Dev 2 分段交件(視窗加寬、自動啟動、視線、側邊欄)凍結在 scratchpad\deliver-pet;等 r6-accept/frame 跑完再合併。GPU 記憶體處理中。
- 04:15 四套測試:headache 25/25、flows 16/16、accept 只剩已知遠處視線、frame 只剩桌寵舊視窗大小(測試用 260×300,要改用新的 stage/margin)。deliver-pet 已合併到工作樹,單元 5/5。等 Dev 1 交 C–F 後 QA round6 一次驗(裝備+桌寵+C–F),再 commit+push、最終打包。
- 04:17 定時檢查。
- 04:30 QA round6:桌寵取景與點擊區通過、程式審查無 bug;裝備 6 項(圍巾黑線必修)交 Dev 1 併入 deliver-4。新增 suite-gear.json。
- 04:31 deliver-4(第三批 A–F 不含 E)合併到工作樹。決定:臉貼圖 8 倍退回 4 倍(省約 58MB)。背斑對照 round6/back-spots.png 待使用者選。Dev 1 修 round6 項目 → deliver-5,QA round7 驗完 commit。
- 04:32 QA 更新 backMark 測試預期;applySnapshot 補 features 預設交 Dev 1(併 deliver-5)。
- 04:47 定時檢查。
- 04:55 deliver-5(12 檔)合併,QA round7 驗收中,通過即 commit+push。Dev 1 待命。Dev 2 查 GPU 記憶體中。
- 05:12 QA round7 通過,commit+push。剩:Dev 2 GPU 記憶體、最終打包、低度問題(鰓溝鋸齒、矮寬體型領結)。
- 05:14 最初版 vs 最終版對照圖:artifacts/doro/final/compare.png。Dev 2 記憶體修正驗證長測中(忙碌峰值約 370MB,會回落)。
- 05:17 定時檢查:Dev 2 長測第 5 分鐘平穩(2D 125MB、3D 282MB);G 交給 QA(round8)。交件時要確認「睡覺動作觸發停止」視線輪詢測試是否已過。
- 05:24 QA round8:看板被切是上一輪取景造成的退步(QA 更正 round7 漏看);Dev 1 修 4 項 → deliver-6。長測 3D DOM 節點升到 1046,請 Dev 2 查。
- 05:36 GPU 記憶體:原因是切到 3D 時留下未釋放的 WebGL context,修正(dispose 加 forceContextLoss)其實已隨 2110d59 進版;該 commit 訊息寫的 Known issue 已不成立。accept-power、accept-race 34 項通過。DOM 節點約 1130 封頂,是快取不是洩漏;睡覺輪詢 FAIL 是測試寫法。決定:sleep 維持 15 fps(省約 4% 單核心,但沒人看過 8 fps 是否頓),frame-loop 不動。等 Dev 1 deliver-6 → 合併測試 → 重量桌寵留白 → 最終打包。
- 05:47 定時檢查:Dev 1 進行中,已在跑交件前的 frame/gear 測試。交件後順序:看 diff 合併 → QA 複驗與美術看圖 → 重量留白 → 打包。
- 05:54 deliver-6 合併到工作樹(看板取景、半空跳位、化石頭盔、背包肩帶、鰓溝加密)。QA round9、美術看圖、Dev 2 重量留白同時進行;通過即 commit+push 再打包。
- 05:54 美術 round9 通過、無必修;小修(頭盔裂紋、紅圍巾改莓紅、皇冠寶石、抱頭手掌輪廓)交 Dev 1 → deliver-7。QA round9 與 Dev 2 留白進行中。
- 06:02 deliver-7 交件(只改 equipment.basic.json:圍巾莓紅、皇冠、頭盔裂紋),看圖通過;等 QA round9 跑完再合併。3D 抱頭手掌輪廓試過會畫到眼睛上,放棄並已還原。
- 06:17 定時檢查:QA(迴歸跑到 frame)與 Dev 2(持物留白)都在進行,無中斷。
- 06:18 QA round9:可 commit、無必修。剩餘低度:3D 桌寵左手旗跳躍切桿頂 10.7px(pet-frame 會 FAIL)、高瘦體型頭盔輪廓細縫、肩帶末端分岔。其他頁手持物出界是舊有、文字仍完整。
- 06:19 4e8244f commit+push;deliver-7 合併到工作樹(未 commit)。打包前最後一批(左手旗出界、高瘦頭盔、肩帶末端、半空換裝)交 Dev 1 → deliver-8,限 07:20。之後 QA 短驗 → commit → Dev 2 打包。
- 06:32 Dev 2 留白重量:3D 389 組有 4 組碰邊,已出 dev2-hold.patch(MARGIN.side 44→60、跳躍高度用實際手持物高度、泡泡跟著頭)。與 Dev 1 第 1 項重疊,請 Dev 1 以此為底審查併入 deliver-8。
- 06:47 定時檢查。
- 06:47 deliver-7 已 commit;deliver-8(含 dev2-hold)合併到工作樹,單元測試已跑,交 QA round10 短驗。
- 07:16 QA round10:可打包、無必修(69 項迴歸 0 FAIL)。commit+push,Dev 2 開始最終打包。低度遺留:背刺+頭盔背面凸點、3D 肩帶較直、極端高瘦草帽線斷續、泡泡會蓋到部分看板文字。
- 07:17 定時檢查。
- 07:17 Dev 2 開始最終打包(scratchpad\rel)。README 寫「不使用任何既有角色的名稱…方便公開使用」,與英文名 Doro 撞名的查證結果不符,等使用者決定名稱後再改。
- 07:47 定時檢查:portable、setup、vsix 已產出到 apps/desktop-pet/dist;Dev 2 量測記憶體中。
- 07:56 最終打包完成。打包時發現免安裝版重複點擊會刪掉執行中的檔案(切 3D 失敗),已加 unpackDirName:true 並驗證。圖示更新。10 分鐘忙碌+60 次切換模式:GPU 237–306MB,閒置 196MB 不再上升。QA 獨立驗打包檔中。
- 08:00 QA 獨立驗打包檔:可交付、無必修(portable 實跑、重複點擊、內容與 HEAD 一致)。發現強制結束整個程序會留 756MB 暫存;文件已補。Dev 2 做啟動時清理,08:30 前交件,QA 驗過才換打包檔,否則維持 0.2.0。
- 08:17 定時檢查:Dev 2 做 0.2.1 啟動清理。
- 08:19 Dev 2 交 0.2.1(deliver-9、dist-021);統籌逐行看過清理條件,QA 獨立驗收中(隔離 TEMP)。注意:使用者開 0.2.1 免安裝版後 nseF61、nsjB10E 會被自動清掉,要先告知。
- 08:27 QA 通過 0.2.1,dist 換成 0.2.1(0.2.0 移到 scratchpad)。更正:nseF61、nsjB10E、nsuF71 都沒有 app\Doro Pet.exe,0.2.1 不會自動清,要使用者決定。上一個 commit 訊息說加入打包檢查但檔案被 .gitignore 擋掉,這次改放 test/release/ 補上。
- 08:48 最後巡檢:headache 25/25、flows 16/16、首頁/工作室/圖鑑/看板畫面正常、無 console 訊息。所有 agent 已收工,9 點後總結。
- 09:17 總結交付,定時檢查已刪除。
