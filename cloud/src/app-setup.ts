// The captions carry the meaning. Keep the artwork inline so setup needs no image requests.
const arrow = `<svg class="trail" aria-hidden="true" viewBox="0 0 48 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
<path d="M3 15Q21 0 42 11" stroke-dasharray="4 5"/><path d="m36 4 8 8-11 2"/></svg>`;

export const STORY = `<ol class="story" aria-label="How to get a transcript">
<li>
<svg class="art" aria-hidden="true" viewBox="0 0 104 104">
  <circle fill="#ffb3c7" stroke="none" cx="49" cy="53" r="42"/>
  <g transform="rotate(-10 46 51)">
    <rect fill="#141414" x="24" y="11" width="47" height="84" rx="10"/>
    <rect fill="#fffdf8" x="21" y="8" width="47" height="84" rx="10"/>
    <rect fill="#c9b8ff" x="26" y="14" width="37" height="66" rx="6" stroke-width="2"/>
    <path d="M39 17h11M41 86h7"/>
    <path d="M27 65q8-14 17-2t18-3v14q0 5-5 5H32q-5 0-5-5Z" fill="#9cc9ff" stroke="none"/>
    <path d="m39 35 15 10-15 10Z" fill="#fffdf8"/>
  </g>
  <path d="m51 66 44-14-20 38-6-17Z" fill="#fffdf8"/><path d="m69 73 26-21"/>
  <path d="m75 24 7-8m-3 17 11-2"/>
</svg>
Share a Reel${arrow}</li>
<li>
<svg class="art" aria-hidden="true" viewBox="0 0 104 104">
  <circle fill="#9cc9ff" stroke="none" cx="53" cy="52" r="42"/>
  <g transform="rotate(5 52 52)">
    <rect x="23" y="22" width="63" height="63" rx="17" fill="#141414"/>
    <rect x="19" y="18" width="63" height="63" rx="17" fill="#fffdf8"/>
    <rect x="30" y="31" width="38" height="30" rx="9" fill="#ffe14a" stroke-width="4"/>
    <path d="M39 41h20M39 50h12M43 60l-5 6" stroke-width="4"/>
    <circle cx="68" cy="60" r="7" fill="#ff4a1c" stroke-width="4"/>
  </g>
  <path d="m60 67 33 11-12 5 7 11-7 4-7-12-8 8Z" fill="#fffdf8"/>
  <path d="m11 25 7 3M16 10l7 8m8-12 1 7"/>
</svg>
Choose Clerk${arrow}</li>
<li>
<svg class="art" aria-hidden="true" viewBox="0 0 104 104">
  <circle fill="#9be3b5" stroke="none" cx="51" cy="53" r="42"/>
  <g transform="rotate(8 51 51)">
    <rect x="27" y="17" width="54" height="72" rx="7" fill="#141414"/>
    <rect x="24" y="14" width="54" height="72" rx="7" fill="#ffe14a"/>
    <rect x="30" y="20" width="42" height="60" rx="3" fill="#fffdf8" stroke-width="2"/>
    <path d="M40 15q0-4 5-4a6 6 0 0 1 12 0q5 0 5 4v9H40Z" fill="#c9b8ff"/>
    <path d="M38 37h26M38 46h23M38 55h25M38 64h13"/>
  </g>
  <circle cx="76" cy="76" r="17" fill="#9be3b5"/>
  <path d="m68 76 6 6 10-12" stroke-width="4"/>
  <path fill="#fffdf8" d="m12 29 3 8 7 3-7 3-3 8-3-8-7-3 7-3Z" stroke-width="2"/>
</svg>
Paste the text</li>
</ol>`;

function icon(paths: string) {
  return `<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

export const INSTALL_ICON = icon('<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>');
const more = icon('<path d="M12 5v.1M12 12v.1M12 19v.1" stroke-width="4"/>');
const share = icon('<path d="M8 9H4v12h16V9h-4m-4 5V2m-4 4 4-4 4 4"/>');
const add = icon('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 7v10M7 12h10"/>');
const check = icon('<path d="m5 12 5 5L20 6"/>');

export const INSTALL_HELP = `<dialog id="installHelp" aria-labelledby="installTitle">
<form method="dialog"><button class="close" aria-label="Close" autofocus>×</button></form>
<h2 id="installTitle">Add to Home Screen</h2>
<ol>
<li id="chromeMenu">${more}<span>Open the <b>Chrome</b> menu</span></li>
<li id="safariMenu" hidden>${share}<span>Tap <b>Share</b> in Safari</span></li>
<li>${add}<span>Choose <b>Add to Home Screen</b></span></li>
<li>${check}<span id="confirmStep">Choose <b>Install</b> for sharing</span></li>
</ol>
<p id="shortcutNote" hidden>To share Reels on iPhone, <a href="/app/ios">set up the Shortcut</a>.</p>
<button type="button" id="promptNow" class="btn" hidden>Install Clerk</button>
</dialog>`;

export const SETUP_CSS = `
main:has(.phone){max-width:510px;padding:20px clamp(18px,5vw,28px) max(32px,env(safe-area-inset-bottom))}
main:has(.phone) header{margin-bottom:clamp(24px,6vh,60px)}
.phone{text-align:center}
.phone h1{font-size:clamp(31px,9.1vw,49px);font-weight:850;letter-spacing:-.04em;line-height:1.12}
.phone h1 span{background:linear-gradient(transparent 62%,var(--mark) 62%,var(--mark) 95%,transparent 95%)}
.phone .intro{color:var(--mute);margin:10px auto 0;font-size:clamp(14px,3.9vw,17px)}
.story{display:flex;list-style:none;padding:0;margin:clamp(22px,4vh,36px) -5px clamp(26px,5vh,44px)}
.story li{position:relative;flex:1;min-width:0;font-size:clamp(12px,3.4vw,15px);font-weight:700;letter-spacing:-.03em}
.story .art{display:block;width:78%;max-width:110px;stroke:var(--ink);stroke-width:3;stroke-linecap:round;stroke-linejoin:round;fill:none;margin:0 auto 8px}
.story .trail{position:absolute;top:25%;left:88%;width:24%}
.phone .action,#promptNow{width:100%;display:flex;justify-content:center;align-items:center;gap:9px;min-height:54px;border:2px solid var(--ink);font-weight:750}
.phone .action:active{transform:translateY(2px);box-shadow:none}
#install{margin:0 0 16px}
#installState{font-size:14px;font-weight:600;margin:12px 0}
#installState:empty{display:none}
#signin{margin:14px 0 0}
.phone:has(#install:not([hidden])) #login{background:var(--white);color:var(--ink);box-shadow:none}
.phone .quota{margin-top:14px}
.phone:has(#link:not(:placeholder-shown),#result:not([hidden])) :is(#android,#iphone){display:none}
.phone form.go:has(#link:not(:placeholder-shown)) #link{flex-basis:100%;text-overflow:ellipsis}
.phone #submit{width:100%}
.phone :focus-visible{outline:3px solid var(--ink);outline-offset:4px}
.phone .result,.phone #histbox{text-align:left}
.phone .extras{margin-top:24px;border-top:1.5px dashed #14141442;padding-top:6px;text-align:left}
.extras summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:46px;font-size:15px}
.extras summary::-webkit-details-marker{display:none}
.extras summary::after{content:"+";font-size:21px;font-weight:500}
.extras details[open]>summary::after{content:"−"}
.extras p{font-size:14px;color:var(--mute)}
.extras a{font-weight:700}
#iphone a{display:flex;min-height:46px;align-items:center;justify-content:space-between;font-size:15px}
#test{margin-bottom:10px}
#installHelp{width:min(calc(100% - 32px),408px);border:2.5px solid;border-radius:20px;padding:22px;background:var(--white);color:var(--ink);box-shadow:5px 5px 0 var(--ink)}
#installHelp::backdrop{background:#17140eb0}
#installHelp h2{font-size:clamp(17px,5vw,22px);letter-spacing:-.04em;margin:4px 24px 0 0}
.close{position:absolute;right:6px;top:10px;width:44px;height:44px;background:none;color:inherit;border:none;cursor:pointer;font-size:26px}
#installHelp ol{padding:0;list-style:none;margin:18px 0 0}
#installHelp:has(#promptNow:not([hidden])) ol{display:none}
#promptNow{margin-top:20px}
#installHelp li{display:flex;align-items:center;gap:14px;padding:10px 0;font-size:15px}
#installHelp li svg{width:40px;height:40px;flex-shrink:0;padding:7px;border:2px solid;border-radius:10px;background:#9cc9ff}
#installHelp li:nth-child(3) svg{background:var(--mark)}
#installHelp li:last-child svg{background:#9be3b5}
#installHelp p{font-size:14px;margin-top:16px}
@media(max-height:660px){main:has(.phone) header{margin-bottom:18px}.story{margin:18px 0}.story .art{max-width:74px}}
`;
