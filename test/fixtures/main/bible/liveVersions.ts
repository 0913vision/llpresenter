/** Excerpts of the sources' HTML structures with fixture text. */
export const hanChapter = `<div id="tdBible1"><b>개역한글</b>
<span><span class="number">1&nbsp;</span>첫 절</span>
<span><span class="number">2&nbsp;</span>둘째 절</span></div>`;

export const saeChapter = `<div id="tdBible1"><b>표준새번역</b>
<font class="smallTitle">제목</font>
<span><span class="number">1&nbsp;</span><font size="2">각주</font>첫 절</span>
<span><span class="number">2–3&nbsp;</span>이어진 본문</span></div>`;

export const cogJoel = `<div id="tdBible1"><b>공동번역</b>
<font class="chapNum">제 4 장</font>
${Array.from(
  {length: 21},
  (_, index) =>
    `<span><span class="number">${index + 1}&nbsp;</span>본문 ${index + 1}</span>`,
).join('')}</div>`;
