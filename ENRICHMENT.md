# 免費資料與 V2 模型

## 較長歷史與訓練視窗驗證

```powershell
node backfill.mjs 2025-11-01 2026-09-30
node compare-history.mjs
node sites/football-ev/sync-data.mjs
```

`backfill.mjs` 會分月下載馬會賽果，最多四個月並行。每個月必須完整下載、核對總數後才會保存到 `data/history-months/`；重跑會跳過已完成月份。暫時性網絡／HTTP 429／5xx 最多重試三次。所有月份完成後，先備份原有資料，再按比賽 ID 合併到 `data/hkjc-results.json` 及 CSV。原始回應保留於 `data/raw/`；較新觀察的比分修訂及退款排除會覆蓋舊版本。

可把開始日期設得更早繼續補資料，但不代表更久資料一定更適合模型。現有比較固定以 2026 年 9 月作驗證期，按共同樣本 log loss 選擇 30／180／365 日視窗，再以 2026 年 10 月 1 日至 11 月 1 日作獨立的日期前推測試。最終測試不參與揀選視窗。每場預測只用當日前的資料，較近比賽仍使用 180 日半衰期權重。

結果保存在 `data/history-comparison.json`，採用視窗記在歷史資料的 `modelSettings.lookbackDays`，CLI／網站／重建回測共用。直接比較指標只用三個模型都能預測的共同場次，同時另列每個視窗的可預測數，避免把覆蓋率提升錯當準確率改善。另列同聯賽歷史主客和頻率基線，以及預測信心與實際命中率分組。

此評估只比較賽果＋對手模型，沒有可回溯的傷停／正選／xG 快照就不驗證那些修正，也不計投注 ROI。增加資料本身不保證盈利或準確率改善。為保持網站操作速度，賽果對照表只生成最近 45 日；全部較早資料仍供模型訓練，CSV 保留完整已下載歷史。

## 日期篩選及賽果對照

網站可以按香港開波日期篩選「賽程分析」或「預測 vs 實際賽果」。「尋日」按香港日期計算並切到對照表。對照列出主客和預測、最可能比分、實際全場比分、分開的主客和／比分命中判定，以及預測來源。

先用 `node hkjc.mjs results 2026-10-31 2026-11-02 data/hkjc-recent-results.json` 更新最近區間，再執行 `node sites/football-ev/sync-data.mjs`。同步會合併既有歷史及更新區間的有效賽果，從原始回應保留香港開波時間及中英文隊名。被最新回應排除的場次不保留舊的有效結果。

同步會建立 `data/hkjc-review.json`／CSV。沒有事前存檔的比賽一律標示「重建回測」，按當日之前、同聯賽歷史賽果重建 V2 預測，不使用當日或更遲賽果，也不使用今日才擷取的 xG、傷停、正選。這不是當時可得資料的完整復原（例如歷史比分修訂未有逐版存檔），不能當作實盤績效。未知球隊保留實際賽果，但不計入命中率分母。

從本次開始，每次同步只會在開波前將未來比賽的預測追加保存到 `data/prediction-archive.json`；不會倒填生成時間。將來有賽果時，對照優先使用同場、同截止日期、開波前保存的最新預測，並標為「已保存賽前預測」。目前不是背景自動記錄，須執行同步。主客和命中率跟首選比分命中率分開計算；沒有歷史賽前賠率就不計投注 EV／ROI。

```powershell
node hkjc.mjs odds
node enrich.mjs
node sites/football-ev/sync-data.mjs
node --test test.mjs hkjc.test.mjs model.test.mjs
node validate-model.mjs
```

`enrich.mjs` 不需 API key，讀取英超官方 FPL 的球員、賽程、門將逐場紀錄，以及 ESPN 公開賽前名單。輸出 `data/enrichment.json`，原始回應保存在 `data/raw/`。目前只覆蓋可精確配對的英超比賽，其他聯賽仍用馬會賽果＋對手攻守能力。每次手動執行更新，不會在背景刷新。

官方資料來源：https://fantasy.premierleague.com/api/bootstrap-static/ 、https://fantasy.premierleague.com/api/fixtures/ 、https://fantasy.premierleague.com/api/element-summary/{playerId}/ ，以及 https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/summary?event={eventId} 。這些是網站使用的資料服務，未承諾永久穩定。

## xG

免費來源未直接提供球隊逐場射門 xG 表。此版本從 FPL 門將逐場 `expected_goals_conceded` 重建對手隊伍 xG：主隊 xG＝客隊門將 xGC；客隊 xG＝主隊門將 xGC。只有雙方門將合計均覆蓋全場 90 分鐘、FPL 已完場、隊伍／香港日期／比分與馬會一場精確吻合時才使用。未覆蓋或存在歧義的比賽不補假數值。此重建依賴來源的在陣 xGC 定義，並非取得完整射門事件或 Understat 球隊 xG。

模型在有 xG 的歷史場次使用 50% 真實入球＋50% 重建 xG，其他場次只用入球。權重是明示設定，未經跨球季選參或校準。

## 傷停與正選

FPL 的 `status`、`news`、`news_added` 及當輪／下一輪 `chance_of_playing_*` 顯示傷停及上陣資訊；上陣機會不等於正選機會。缺失的機會值不當作 0。轉會／外借不直接當傷停修正。

為減少重複計算已反映於歷史表現的長期傷患，只對球隊上一場後新增的缺陣消息作增量調整。以球員歷史 xGI 份額及防守球員分鐘份額作有上限的情境修正：攻擊最多下調 15%、失球率最多上調 10%；此不是已訓練的因果效果，並未精確估計替補能力。舊傷仍展示，但不再次降低模型入球率。

ESPN 必須在賽前回傳恰好 11 個明確 `starter:true` 才標為已確認。空 roster 及一般球員名單不算正選。未公布時顯示按 FPL 位置、分鐘及上陣資訊排序的估計 11 人，這是選人基線，並非教練陣式預測。

已確認 11 人全部精確配對至 FPL 後，使用平滑 xGI/90 比較估計人選與確認人選，形成最高 ±15% 的攻擊情境調整；配對不完整時不猜測球員效應。確認人選比較取代攻擊傷停懲罰，避免同一缺陣計算兩次。

## 資料時間與驗證

訓練只使用預測香港日期之前的同聯賽賽果。xG 的擷取時間必須早於目標開波時間；球員資訊必須在開波前 7 日內取得。較晚擷取的歷史資訊不可用來冒充當時已知資訊。

網站可以關閉 xG／球員資訊，與純入球＋對手模型比較；官方正選、未公布正選、估計人選及缺失覆蓋會分開顯示。

`validate-model.mjs` 使用日期前推、同聯賽的共同測試場次比較舊模型及 V2 的 log loss／Brier。現有 xG／傷停快照無過去擷取版本，因此此歷史驗證只比較入球模型，不把當前資訊倒灌歷史，也不驗證投注 ROI。
