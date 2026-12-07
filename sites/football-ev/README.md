# 球場觀測站

靜態網站，使用已擷取的馬會資料快照。模型函式由主程式自動產生，與 CLI 相同。

從專案根目錄執行：

```powershell
node hkjc.mjs odds
node sites/football-ev/sync-data.mjs
node sites/football-ev/preview.mjs
```

預覽：http://127.0.0.1:4173 。同步後重新整理即可查看新快照；已部署版本需要重新部署才會更新。

網站亦支援匯入 `data/hkjc-odds.json` 及 `data/hkjc-results.json`，只在瀏覽器目前頁面生效，不會自動上傳或永久保存。支援聯賽篩選、搜尋、EV 排序、正 EV 篩選、單場市場比較、假設單注金額計算及篩選結果 CSV 下載。

所有 EV 按賠率快照計算；超過 15 分鐘會提示快照過期，已過開波時間亦會標示。資料不會在背景自動刷新。模型未完成校準；歷史樣本不足時會提示。
