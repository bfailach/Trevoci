// The illustrated tutors. Each is a flat drawing lit from the left, in front of
// their own place. Mouth and eyes are animated from styles.css.

const PLACES = {
  // Bologna: porticoes at dusk, and a bicycle wheel.
  it: `
    <rect width="400" height="320" fill="#ff7a5c"/>
    <circle cx="86" cy="92" r="46" fill="#ffc46b"/>
    <path d="M0 210 60 178 96 200 150 150 176 170 176 90 200 78 224 90 224 168 300 140 400 186V320H0Z" fill="#e2503f"/>
    <g fill="#8f2436"><path d="M0 176H400V200H0Z"/>
      <path d="M0 200H22V320H0ZM102 200H124V320H102ZM276 200H298V320H276ZM378 200H400V320H378Z"/>
      <path d="M22 200H102V240A40 40 0 0 0 22 240ZM298 200H378V240A40 40 0 0 0 298 240Z"/></g>
    <g fill="none" stroke="#ffd9a8" stroke-width="4"><circle cx="340" cy="282" r="30"/>
      <path d="M340 252V312M310 282H370M319 261 361 303M361 261 319 303" stroke-width="1.5"/></g>`,
  // Marseille: the harbour, a ferry and a lighthouse.
  fr: `
    <rect width="400" height="320" fill="#4d7cff"/>
    <path d="M0 0H400V70Q300 110 200 84T0 100Z" fill="#7da0ff"/>
    <path d="M0 196 70 150 128 176 190 156 262 188 400 166V320H0Z" fill="#2c50c9"/>
    <rect y="206" width="400" height="114" fill="#17318f"/>
    <path d="M30 206H118L106 232H44Z" fill="#fff"/><path d="M52 184H100V206H52Z" fill="#ffd0dc"/><path d="M72 162H86V184H72Z" fill="#ff6d8d"/>
    <path d="M326 206 332 112H352L358 206Z" fill="#fff"/><path d="M330 142H354L355 162H329Z" fill="#ff6d8d"/><path d="M328 100H356V112H328Z" fill="#17318f"/><path d="M333 84H351V100H333Z" fill="#ffe27a"/>
    <g stroke="#4d7cff" stroke-width="4" stroke-linecap="round"><path d="M20 252H70M130 268H166M250 250H300M340 276H384M40 296H88"/></g>`,
  // Chengdu: night windows seen from the radio studio.
  zh: `
    <rect width="400" height="320" fill="#0c7a6b"/>
    <circle cx="322" cy="66" r="34" fill="#ffe27a"/><circle cx="308" cy="58" r="30" fill="#0c7a6b"/>
    <path d="M0 150H54V110H104V170H140V84H176V320H0ZM400 160H352V122H306V176H262V96H226V320H400Z" fill="#075348"/>
    <g fill="#ffe27a"><path d="M14 168H28V182H14ZM66 128H80V142H66ZM66 156H80V170H66ZM152 104H164V116H152ZM238 118H250V130H238ZM320 142H334V156H320ZM364 180H378V194H364ZM364 208H378V222H364ZM14 200H28V214H14Z"/></g>
    <path d="M0 232H400V320H0Z" fill="#043c35"/>
    <g><path d="M46 214H78V262A16 16 0 0 1 46 262Z" fill="#ff8f5a"/><path d="M46 230H78M46 244H78" stroke="#043c35" stroke-width="4"/><path d="M60 278H64V320H60Z" fill="#ff8f5a"/></g>`,
};

const PEOPLE = {
  it: {
    skin: "#f2b48c", shade: "#d98f6c", lip: "#a5312f", brow: "#8d8a92",
    back: `<path d="M138 132C130 66 164 40 204 40S274 70 264 138C266 168 256 184 246 190H156C144 180 138 160 138 132Z" fill="#c9c6cf"/>`,
    front: `<path d="M146 126C146 84 170 60 206 60 240 60 258 88 256 126 246 104 226 94 204 98 186 84 158 98 146 126Z" fill="#e8e6ec"/><circle cx="214" cy="36" r="22" fill="#e8e6ec"/><path d="M214 14A22 22 0 0 1 214 58 30 30 0 0 0 214 14Z" fill="#c9c6cf"/>`,
    clothes: `<path d="M84 320C88 250 130 226 170 220H232C274 226 314 250 318 320Z" fill="#23425c"/><path d="M232 220C274 226 314 250 318 320H256C262 282 252 246 232 220Z" fill="#17304a"/><path d="M162 222 200 262 240 222 226 212H174Z" fill="#ffd35c"/><path d="M144 262H172V320H144ZM232 262H260V320H232Z" fill="#3c6485"/>`,
    extra: `<g fill="none" stroke="#7a1f33" stroke-width="4"><circle cx="180" cy="138" r="17"/><circle cx="226" cy="138" r="17"/><path d="M197 136Q203 131 209 136"/></g>`,
  },
  fr: {
    skin: "#9a5f3f", shade: "#7c4629", lip: "#5e2420", brow: "#1f1416",
    back: `<path d="M144 130C138 74 170 52 204 52S268 76 260 132Z" fill="#1f1416"/>`,
    front: `<path d="M142 104C146 60 178 44 206 46 240 46 262 66 264 104 226 92 180 92 142 104Z" fill="#ff6d8d"/><path d="M206 46C240 46 262 66 264 104 254 100 244 98 234 97 236 74 226 56 206 46Z" fill="#dd4a6d"/><path d="M140 100C180 86 226 86 266 100V116C226 102 180 102 140 116Z" fill="#ff8fa8"/>`,
    clothes: `<path d="M84 320C88 252 130 230 172 224H230C272 230 314 252 318 320Z" fill="#fff"/><path d="M96 280Q200 306 308 280L313 296Q200 322 90 296ZM118 250Q200 276 288 250L298 262Q200 290 106 262Z" fill="#17318f"/><path d="M172 224Q201 250 230 224L236 236Q201 264 166 236Z" fill="#dfe5f7"/>`,
    extra: `<path d="M158 160C160 196 180 212 203 212S246 196 248 160C240 176 226 172 203 172S166 176 158 160Z" fill="#1f1416" opacity=".9"/>`,
  },
  zh: {
    skin: "#fbd0ae", shade: "#e8ac88", lip: "#c23a45", brow: "#22161c",
    back: `<path d="M134 128C130 68 164 44 204 44S276 70 270 132V214H134Z" fill="#22161c"/>`,
    front: `<path d="M144 134C142 86 168 62 204 62S262 86 260 134C254 128 252 120 252 112H154C152 120 150 128 144 134Z" fill="#22161c"/><path d="M160 76Q200 58 238 76" stroke="#4b3540" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    clothes: `<path d="M84 320C88 252 130 230 172 224H230C272 230 314 252 318 320Z" fill="#ffd35c"/><path d="M230 224C272 230 314 252 318 320H262C264 282 252 248 230 224Z" fill="#eab02f"/><path d="M170 224Q201 214 232 224V238Q201 252 170 238Z" fill="#fff0bf"/>`,
    extra: `<path d="M134 136C130 60 168 32 204 32S278 60 272 136" fill="none" stroke="#ff8f5a" stroke-width="9"/><rect x="124" y="122" width="22" height="46" rx="11" fill="#ff8f5a"/><rect x="258" y="122" width="22" height="46" rx="11" fill="#dd6c38"/><path d="M134 164Q138 206 172 200" fill="none" stroke="#ff8f5a" stroke-width="4"/><circle cx="174" cy="200" r="6" fill="#043c35"/>`,
  },
};

const face = (p) => `
  ${p.back}
  <path d="M180 190H226V228Q203 252 180 228Z" fill="${p.shade}"/>
  ${p.clothes}
  <path d="M152 126C152 90 174 72 204 72S254 90 254 126C254 176 232 208 203 208S152 176 152 126Z" fill="${p.skin}"/>
  <path d="M230 80C246 90 254 106 254 126 254 176 232 208 203 208 226 190 240 160 238 126 238 106 236 92 230 80Z" fill="${p.shade}" opacity=".65"/>
  ${p.extra.includes('opacity=".9"') ? p.extra : ""}
  <path d="M168 118Q180 111 192 117M214 117Q226 111 238 118" fill="none" stroke="${p.brow}" stroke-width="5" stroke-linecap="round" class="brows"/>
  <g class="eyes" fill="#241319"><ellipse cx="181" cy="138" rx="5.5" ry="7"/><ellipse cx="225" cy="138" rx="5.5" ry="7"/></g>
  <path d="M202 142Q210 158 201 161" fill="none" stroke="${p.shade}" stroke-width="4" stroke-linecap="round"/>
  <path class="smile" d="M186 178Q203 192 221 177" fill="none" stroke="${p.lip}" stroke-width="5" stroke-linecap="round"/>
  <g class="mouth"><ellipse cx="203" cy="182" rx="15" ry="10" fill="${p.lip}"/><path d="M191 178Q203 173 215 178L213 181H193Z" fill="#fff"/></g>
  ${p.front}
  ${p.extra.includes('opacity=".9"') ? "" : p.extra}`;

/** `mood` is idle, thinking, listening or talking. */
export const stage = (id, label, mood = "idle") => `
  <svg class="stage ${mood}" id="stage" viewBox="0 0 400 320" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${label}">
    ${PLACES[id]}<g class="person">${face(PEOPLE[id])}</g>
  </svg>`;
