// 見た目（明るい・暗い）を、画面が出る前に決める
(function () { try { var t = localStorage.getItem("hub.theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (e) {} })();
