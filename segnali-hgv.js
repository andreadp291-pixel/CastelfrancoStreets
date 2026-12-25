// Cartelli per i mezzi pesanti disegnati dai tag OSM (da hgv-explorer).
// segnaliHgv(tags) restituisce l'HTML dei cartelli, '' se i tag non ne descrivono nessuno.
const segnaliHgv = (() => {
  const DIVIETI = {
      hgv: "Divieto ai mezzi pesanti",
      trailer: "Divieto ai veicoli con rimorchio",
      hazmat: "Divieto alle merci pericolose",
      "hazmat:explosive": "Divieto a esplosivi e infiammabili",
      "hazmat:water": "Divieto a carichi che inquinano le acque",
      "overtaking:hgv": "Divieto di sorpasso per i mezzi pesanti"
  };
  const ECCETTO = 'eccetto';
  const PANNELLI = {
      delivery: ["eccetto", "carico e", "scarico"],
      destination: ["eccetto", "diretti", "in zona"],
      local: ["eccetto", "traffico", "locale"],
      private: ["eccetto", "autorizzati"],
      residents: ["eccetto", "residenti"],
      customers: ["eccetto", "clienti"],
      permit: ["eccetto con", "permesso"],
      agricultural: ["eccetto", "mezzi", "agricoli"],
      forestry: ["eccetto", "mezzi", "forestali"]
  };
  const escapeHtml = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // Chi può passare comunque: valori con un pannello bianco sotto il cartello
  const accessPanels = access => access.split(';').map(v => v.trim()).filter(v => Object.hasOwn(PANNELLI, v));

  // Proporzioni dei segnali italiani (fig. II.52 e II.6-II.69), solo per i valori semplici ("3.5", "3.5 t")
  const wheel = (x, y) => `<circle cx="${x}" cy="${y}" r="3.7" fill="#fff"/><circle cx="${x}" cy="${y}" r="3"/><circle cx="${x}" cy="${y}" r="1.3" fill="#fff"/>`;
  const place = (x, y, scale, inner) => `<g transform="translate(${x} ${y}) scale(${scale})">${inner}</g>`;
  const TRUCK = `<path d="M22.5 22.7h26.3v12.7H22.5zM15.2 26.6h6.6v9.5h27v1.5L45.3 39H13.2v-7.2z"/><path d="M15.9 28h4.7v3.6h-6z" fill="#fff"/>${wheel(18.1, 38.8)}${wheel(41, 38.8)}`;
  const AXLE = '<path d="M16.1 38.6h3.8v9.5h-3.8zM20.8 38.6h3.8v9.5h-3.8zM39.4 38.6h3.8v9.5h-3.8zM44.1 38.6h3.8v9.5h-3.8zM24 42.7h16v1.3H24z"/><circle cx="32" cy="43.3" r="2"/>';
  const CAR = '<path d="M24.5 32.6q7.5-1 15 0l2.4 6q1.6 1 1.6 3v3h-23v-3q0-2 1.6-3zM21.5 44h3.5v3.7h-3.5zM39 44h3.5v3.7H39z"/><path d="M25.7 34q6.3-.8 12.6 0l1.6 4H24.1z" fill="#fff"/><circle cx="23.3" cy="41" r="1.4" fill="#fff"/><circle cx="40.7" cy="41" r="1.4" fill="#fff"/><path d="M20.5 43.3h23" stroke="#fff" stroke-width=".7"/>';

  // Larghezza del testo in rapporto al corpo del carattere
  const textWidth = (text) => [...text].reduce((sum, c) => sum + ({ m: 0.9, w: 0.8, t: 0.4, l: 0.3, '.': 0.3, ',': 0.3, "'": 0.3, '"': 0.5 }[c] ?? 0.6), 0);
  // La virgola è dei cartelli metrici, le altre unità usano il punto
  const signDecimal = (value, unit) => unit === 'm' || unit === 't' ? value.replace('.', ',') : value.replace(',', '.');
  const signLine = (value, unit, x, y, size, maxWidth) => {
      const text = signDecimal(value, unit) + unit;
      return `x="${x}" y="${y}" font-size="${Math.min(size, maxWidth / textWidth(text))}" text-anchor="middle">${text}</text>`;
  };

  // Legge anche le forme sbagliate ma chiare ("33 ft", "5t"): l'avviso resta a parte
  function signValue(raw, unit) {
      const feet = unit === 'm' && /^(\d+)(?:'| ?ft)(?: ?(\d+(?:\.\d+)?)(?:"| ?in))?$/.exec(raw);
      if (feet) return [`${feet[1]}'${feet[2] ? `${feet[2]}"` : ''}`, ''];
      if (unit === 'm' && /^\d+"$/.test(raw)) return [raw, ''];
      const m = (unit === 'm' ? /^(\d+(?:[.,]\d+)?) ?(m?)$/ : /^(\d+(?:[.,]\d+)?) ?(t|kg|st|lbs?|cwt|)$/).exec(raw);
      return m && [m[1], m[2] || unit];
  }

  // Numero come sui cartelli: intero grande, decimali piccoli in basso, unità
  // in alto. Piedi e pollici arrivano senza unità e stanno su una riga sola.
  function signNumber(value, unit, centerY, size, maxWidth) {
      if (!unit) {
          const s = Math.min(size, maxWidth / textWidth(value));
          return `<text ${signLine(value, unit, 32, centerY + s * 0.35, size, maxWidth)}`;
      }
      const [int, dec] = value.split(/[.,]/);
      const small = 0.5;
      const intWidth = textWidth(int);
      const sideWidth = small * Math.max(dec ? textWidth(`,${dec}`) : 0, textWidth(unit));
      const s = Math.min(size, maxWidth / (intWidth + sideWidth));
      const x = 32 + s * (intWidth - sideWidth) / 2;
      const y = centerY + s * 0.35;
      return `<text x="${x}" y="${y}" font-size="${s}" text-anchor="end">${int}</text>`
          + (dec ? `<text x="${x}" y="${y}" font-size="${s * small}">${signDecimal(`.${dec}`, unit)}</text>` : '')
          + `<text x="${x + s * 0.04}" y="${y - s * 0.4}" font-size="${s * small}">${unit}</text>`;
  }

  const LIMIT_SIGNS = {
      'maxweightrating:hgv': ['t', (v, u) => place(-2.7, -2.7, 1.12, TRUCK) + `<text fill="#fff" ${signLine(v, u, 37.2, 33.5, 11, 26)}`],
      maxweightrating: ['t', (v, u) => signNumber(v, u, 32, 34, 37)],
      maxweight: ['t', (v, u) => signNumber(v, u, 32, 34, 37)],
      'maxweight:hgv': ['t', (v, u) => signNumber(v, u, 23.5, 20, 28) + place(12.8, 23, 0.62, TRUCK)],
      maxaxleload: ['t', (v, u) => signNumber(v, u, 22.5, 19, 27) + AXLE + '<path d="M31.2 32h1.6v3h2.2l-3 4.6-3-4.6h2.2z"/>'],
      maxheight: ['m', (v, u) => (v && signNumber(v, u, 32, 31, 37)) + '<path d="M26 11.2q6-2 12 0l-6 6zM26 52.8q6 2 12 0l-6-6z"/>'],
      maxwidth: ['m', (v, u) => signNumber(v, u, 32, 28, 28) + '<path d="M11.2 26q-2 6 0 12l6-6zM52.8 26q2 6 0 12l-6-6z"/>'],
      maxlength: ['m', (v, u) => place(1, -4, 1, TRUCK) + `<text ${signLine(v, u, 32, 48.5, 9, 18)}<path d="M14.5 45.5l5-2.8v2h3v1.6h-3v2zM49.5 45.5l-5-2.8v2h-3v1.6h3v2z"/>`]
  };
  const BAN_SIGNS = {
      hgv: place(0.6, 0.6, 1, TRUCK),
      trailer: `<path d="M11.7 22.6h13.5v11.2H32V22.6h20.3q2.2 6 1.6 12.7H10.1q-.6-6.7 1.6-12.7zM10.4 36h14.8v3.2H11.5zM32 36h21.6l-1.1 3.2H32z"/>${wheel(17.6, 38.8)}${wheel(40, 38.8)}`,
      hazmat: '<path d="M20.7 18.4q11.3-.7 22.6 0v19.2H20.7zM20.7 38.4h22.6v2.5H20.7z"/><path d="M23.3 21.2h17.4v13.8H23.3z" fill="#ff6600"/>' + place(10.67, 15.5, 0.667, AXLE),
      'hazmat:explosive': '<path d="M28 31.3L21.4 22l5 2.5L22.7 16l5.2 5-.7-6 4 5 1.9-6 1.4 7 7.2-4.5-4 6.5 7.5-2.5L38 27l-1 4.3z" fill="#ff6a13"/><path d="M29.8 31.3L28.3 26l2.7 2 1.8-5.5 1.6 4.5 3-1.5-1.4 3.3-1.2 2.5z" fill="#f6e500"/>' + CAR,
      'hazmat:water': '<rect x="21.2" y="13.8" width="21.6" height="14.2" rx="7.1"/><rect x="22.8" y="15.4" width="18.4" height="11" rx="5.5" fill="#fff"/><rect x="23.9" y="16.5" width="16.2" height="8.8" rx="4.4" fill="#ff6600"/><path d="M20.7 29h22.6v2H20.7zM20.7 31.8h22.6v2.4H20.7z"/>' + place(10.67, 9, 0.667, AXLE) + '<path d="M21 43.2q2.75-2.2 5.5 0t5.5 0 5.5 0 5.5 0M21 46.6q2.75-2.2 5.5 0t5.5 0 5.5 0 5.5 0" fill="none" stroke="#00458f" stroke-width="1.5"/>',
      'overtaking:hgv': `<g fill="#d40000"><path d="M13.5 20.7q9-.6 18.1 0v15.6H13.5zM13.5 37h18.1v2H13.5z"/>${place(5.54, 18.9, 0.53, AXLE)}</g>${place(20, 10.9, 0.7, CAR)}`
  };

  // Simboli dei pannelli di eccezione (modello II.4-b), in un riquadro 40x30
  const PANEL_ICONS = {
      delivery: '<circle cx="11" cy="3.2" r="2.7"/><path d="M11 9.3L9.8 17.5" fill="none" stroke-width="4.8"/><path d="M9.4 18L5 28.3M10 17.5l4 5.3-2 5.5" fill="none" stroke-width="3"/><path d="M12 9l5.8 6.8" fill="none" stroke-width="2.3"/><path d="M17.5 13.5L29 27.3l3-2.5" fill="none" stroke-width="1.5"/><path d="M21.3 15.2l7-5.8 7.7 9.2-7 5.8z" stroke="none"/><circle cx="23.5" cy="26.3" r="2.3" fill="#fff" stroke-width="1.3"/>',
      agricultural: '<path d="M4 10.5h15.5l2.3 7.7H6.5zM13 19.6h10l-1 2.6h-8z" stroke="none"/><circle cx="27" cy="2.7" r="2.3"/><path d="M27.5 7.5l.8 4.3-5 1.5-1.3 4.7" fill="none" stroke-width="3"/><path d="M26.5 8l-6 2.7" fill="none" stroke-width="1.6"/><circle cx="30" cy="20.5" r="9" fill="#fff"/><circle cx="30" cy="20.5" r="8"/><circle cx="30" cy="20.5" r="2.8" fill="#fff"/><circle cx="9" cy="23.8" r="5.5" fill="#fff"/><circle cx="9" cy="23.8" r="4.7"/><circle cx="9" cy="23.8" r="1.8" fill="#fff"/>',
      forestry: '<path d="M12 1l5.5 8.5H15l4.5 7H16l5.5 8.5h-8V29h-3v-4h-8L8 16.5H4.5l4.5-7H6.5zM28 5l5 7.5h-2.3l4.2 6.3h-3l4.8 7.2h-7.2V30h-3v-4h-4.3l-4.1-6.2h3.7l-2.2-3.8 4.4-3.5h-2z" fill="#2f8f49"/>'
  };

  function sign(label, inner, exceptions = []) {
      let height = 64;
      const plates = exceptions.map(key => {
          const icon = PANEL_ICONS[key];
          const lines = icon ? [ECCETTO] : PANNELLI[key];
          const top = height + 2;
          height = top + lines.length * 11 + (icon ? 37 : 5);
          return `<rect x="1" y="${top}" width="62" height="${height - top - 1}" rx="3" fill="#fff" stroke="#1d1f21" stroke-width="1.5"/>`
              + lines.map((line, i) => `<text x="32" y="${top + 11 + i * 11}" font-size="10.5" text-anchor="middle">${line}</text>`).join('')
              + (icon ? `<g transform="translate(12 ${top + 14})" stroke="#000" stroke-width="0" stroke-linecap="round" stroke-linejoin="round">${icon}</g>` : '');
      }).join('');
      return `<svg class="sign" viewBox="0 0 64 ${height}" role="img" aria-label="${label}"><circle cx="32" cy="32" r="32" fill="#1d1f21" opacity=".35"/><circle cx="32" cy="32" r="31.6" fill="#fff"/><circle cx="32" cy="32" r="30.5" fill="#d40000"/><circle cx="32" cy="32" r="23" fill="#fff"/>${inner}${plates}</svg>`;
  }

  function signsFor(t) {
      let html = '';
      const panels = accessPanels(t.hgv || '');
      if (panels.length) html += sign(`${DIVIETI.hgv}, ${panels.map(key => PANNELLI[key].join(' ')).join(', ')}`, BAN_SIGNS.hgv, panels);
      for (const [key, drawing] of Object.entries(BAN_SIGNS)) {
          if (t[key] === 'no') html += sign(DIVIETI[key], drawing);
      }
      for (const [key, [unit, draw]] of Object.entries(LIMIT_SIGNS)) {
          const value = signValue(String(t[key] || ''), unit);
          if (value) html += sign(escapeHtml(`${key} ${signDecimal(...value)} ${value[1]}`.trim()), draw(...value));
      }
      return html && `<div class="signs">${html}</div>`;
  }

  return signsFor;
})();
