const form = new FormData();
form.append("audio", document.querySelector("input[type=file]").files[0]);
form.append("options", JSON.stringify({
  searchMode: "restricted-surahs",
  surahs: [1, 112, 113, 114],
  precision: "balanced"
}));

const response = await fetch("http://127.0.0.1:17863/v1/analyze", {
  method: "POST",
  body: form
});

console.log(await response.json());
