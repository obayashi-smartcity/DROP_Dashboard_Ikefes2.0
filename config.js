// ダッシュボードの設定
// apiUrl：集計 API（GAS の Webアプリ、末尾が /exec）。閲覧にはパスワードが必要。
// targets：KPI の目標値（Ikefes1.0 と同じ値）。like は目標なし。access は、9/25 からの利用者の合計（みんまちDROPと埋め込みMAP。重複なし）と比べる
// map：投稿マップの背景地図（CARTO）
// version：画面のバージョン。更新のタイミングは AGENTS.md を参照
window.DASHBOARD_CONFIG = {
  apiUrl: "https://script.google.com/macros/s/AKfycbwy0vPhO75g-A00XbOEkndKVpdZRo7eyx7vqnx3VNZpHnfW3BqCz9zYHvmqIkK3mjlJ6A/exec",
  targets: { access: 3400, signup: 500, poster: 100, stamp: 300, like: 0 },
  map: {
    cartoApiKey: "cb1_3mnu_1_9357092faaed80e557d7e696",
    tile: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
  },
  version: "v2.7.0"
};
