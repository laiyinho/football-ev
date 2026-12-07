# 足球賽果預測及 HKJC EV

V2 已加入對手攻守強弱、主客和傾向及最高機率的五個比分。免費進階資料接駁方法及限制見 [ENRICHMENT.md](ENRICHMENT.md)。

已支援馬會入球大細（HIL）：`node hkjc.mjs odds` 同時下載主客和及多個大細球數，另輸出 `data/hkjc-odds-hilo.csv`。`node hkjc.mjs ev MATCH_ID` 會在報告附上各球數的大／細、全贏／半贏／走盤／半輸／全輸機率及 EV。網站可切換市場、選擇單場球數及匯出所有可用大細盤口。

大細以預測兩隊入球率之和作 Poisson 總入球分布。整數球數有走盤，分球數等分本金結算；EV 使用贏／輸本金份額，不能一律用二元公式。歷史對照的大細球數是可調參考線，不代表當時實際盤口，沒有歷史賠率就不計 EV／ROI。大細機率尚未獨立校準或證明盈利。[馬會入球大細規則](https://special.hkjc.com/e-win/zh-HK/betting-info/football/hilo/)。

使用 Node.js 18 或以上，無需額外套件。已接駁馬會公開足球網頁使用的資料服務，可下載賽程、主客和賠率及指定日期範圍的歷史賽果。

## 下載馬會資料

在此資料夾開啟 PowerShell：

```powershell
# 更新目前賽程及主客和賠率
node hkjc.mjs odds

# 下載指定日期範圍的歷史賽果（包含首尾日期，按馬會查詢日期）
node hkjc.mjs results 2026-10-01 2026-11-01

# 用馬會 match ID 或 match code 計 EV，每次會重新擷取最新賠率
node hkjc.mjs ev 50078826
```

最後一個 ID 只是使用方式示例，請從最新賽程檔選擇尚未開波的場次。已下架的比賽會報錯。程式按需執行下載，並非背景持續更新。

輸出檔案：

| 檔案 | 內容 |
| --- | --- |
| `data/hkjc-odds.json` | 賽程、球隊 ID、中英文隊名、聯賽、開波時間、主客和賠率、售賣狀態及擷取時間 |
| `data/hkjc-odds.csv` | 方便 Excel 閱讀的賠率列表，UTF-8 BOM |
| `data/hkjc-results.json` | 已確認常規全場比分，以及被排除場次及原因 |
| `data/hkjc-results.csv` | 歷史賽果，附聯賽代碼、球隊 ID、比賽 ID |
| `data/hkjc-ev.json` | 最近一次成功的 EV 計算，附使用的賠率及資料擷取時間 |
| `data/raw/` | 每次成功下載的原始回應，按時間保存供核對 |

`odds` 可指定輸出 JSON 路徑；`results` 可在日期後加輸出 JSON 路徑；`ev` 可在場次 ID 後指定歷史賽果 JSON。JSON／CSV 最新檔案會覆寫，原始回應會另存。

官方網頁：[主客和](https://bet.hkjc.com/ch/football/had)、[賽果](https://bet.hkjc.com/ch/football/results)。資料直接來自 `https://info.cld.hkjc.com/graphql/base/`，不需登入或 API key。這是官網內部使用的查詢服務，並非有穩定性保證的開發者 API；馬會改版時可能需要更新 `queries/` 內的查詢格式。實測分頁為每頁 20 場、從第 1 筆開始；中途頁數異常或總數變動會報錯，避免輸出不完整歷史。

## 賠率與比分處理

- 以 `H`／`D`／`A` 代碼配對主勝／和／客勝，避免馬會回應的 H/A/D 排列導致錯位。
- 保留即場或停售市場的狀態；EV 只接受尚未開波、正售賣且三個選項有效的主客和市場。
- 市場的 `inplay` 欄位代表該市場支援即場，不能用來判斷比賽是否已開波；程式會檢查比賽狀態及開波時間。
- 歷史只取官方已確認的常規全場入球比分，選擇最新確認版本，排除半場、角球、加時及主客和退款場次。
- 訓練日期由開波時間轉換成香港日期，同日或更遲的賽果不會用於預測。
- `ev` 用馬會球隊 ID 配對。本土聯賽按同一聯賽訓練。跨聯賽球會賽事結合本土聯賽攻守表現與相關盃賽賽果，並以歷史交手估計聯賽之間的強弱。男子歐戰使用 UEFA 完季係數與本土聯賽表現作攻守強度起點。
- `node backtest-uefa.mjs` 會用前段賽事選權重、後段賽事測試，輸出 `data/uefa-backtest.json`。係數資料從 [歷季排名鏡像](https://kassiesa.net/uefa/data/method5/trank2026.html) 整理，以七月一日作下一季啟用日。

歷史查詢只涵蓋馬會回傳的比賽，並非所有足球比賽。歷史結果沒有當時完整的賽前賠率軌跡；從現在開始保存的賠率快照亦不等同已取得過往收市賠率。

## 模型與 EV

`EV = 預測機率 × 包含本金的十進制賠率 − 1`。

例如機率 55%、賠率 2.00，模型每投注 $1 的期望淨收益為 $0.10，即 EV +10%。這是模型估計，並非保證回報。市場水位調整後的機率也不等於已驗證的真實機率。

V2 使用 180 日時間半衰期的聯合攻守 Poisson 模型，以正則化抑制小樣本波動。每場同時考慮對手進攻及防守能力。有可用 xG 時以 50% 入球＋50% xG 作為訓練目標。傷停／正選修正屬有上限的情境假設，並非已學習或校準的效果。未完成跨球季機率校準；最近一個月資料的樣本仍偏少，未知球隊會報錯。

HKJC 固定賠率派彩以投注額乘賠率計算，實際派彩有一毫子取整；此版本 EV 未計取整，支援正常結算的主客和及入球大細單注。[馬會規則](https://special.hkjc.com/e-win/en-US/betting-info/football/had/)。亞洲讓球未支援。

## 手動 CSV 及測試

原有手動輸入方法仍可使用：

```powershell
node predict.mjs predict example.csv "Team A" "Team B" 2026-02-01 2.10 3.30 3.40
node predict.mjs backtest your-single-league-history.csv
node --test test.mjs hkjc.test.mjs
```

`example.csv` 是虛構示範資料。手動 CSV 須為 UTF-8，日期 YYYY-MM-DD，欄位 `date,home,away,home_goals,away_goals`；同一檔只放同一聯賽、同一常規時間口徑，隊名須一致。三個賠率依次為主勝、和、客勝。

**勿將含多個聯賽的 `hkjc-results.csv` 直接交給原有 `predict` 或 `backtest`**；先按 `league_code` 篩選，或使用會自動篩選的 `hkjc.mjs ev`。

原有回測最少 30 場之後開始評估，輸出 log loss、三類 Brier score，以及歷史主客和頻率基線的 log loss（越低越好）。沒有歷史賽前賠率，所以不提供投注 ROI。
