(() => {
  const moon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13.5A9 9 0 0 1 10.5 3.1 9 9 0 1 0 20.9 13.5Z"/></svg>';
  const sun='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42M6.35 17.65l-1.42 1.42"/></svg>';
  let theme='light';try{theme=localStorage.getItem('spreadsheet-manager-theme')||'light'}catch{}
  const button=document.getElementById('themeToggle');function apply(){document.documentElement.dataset.theme=theme;if(button){button.innerHTML=theme==='dark'?sun:moon;button.setAttribute('aria-label',theme==='dark'?'Switch to light mode':'Switch to dark mode');button.title=button.getAttribute('aria-label')}}apply();button?.addEventListener('click',()=>{theme=theme==='dark'?'light':'dark';try{localStorage.setItem('spreadsheet-manager-theme',theme)}catch{}apply()});
})();
