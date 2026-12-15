'use strict';

(() => {
  const averageAttribute = 'data-petedu-average';
  const countAttribute = 'data-petedu-average-count';
  const subjectSelector = '.date-grid__cell_type_row-name';
  const valueSelector = 'feature-estimate-cell .estimate__value';
  const format = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  let paletteCache = new WeakMap();
  let annotated = new Set();
  let queued = null;
  let roundingThreshold = gradeRounding.defaultThreshold;

  function onGrades() {
    return /^\/estimate(?:\/|$)/.test(location.pathname) ||
      /^#\/?estimate(?:[/?]|$)/.test(location.hash);
  }

  function gradePalette(grid) {
    const values = [...grid.querySelectorAll(valueSelector)].filter(value =>
      !value.closest('v-tooltip, v-dialog') && /^[1-5]$/.test(value.textContent.trim()));
    const example = values.find(value => value.closest('.estimate'));
    const source = example?.closest('.estimate');
    let colors = {};
    if (source) {
      const signature = source.outerHTML + getComputedStyle(example).color;
      let cached = paletteCache.get(grid);
      if (cached?.signature !== signature) {
        // Preserve Angular's scoped-style attributes. Hidden clones provide
        // the site's colors even when the period has no mark of a given grade.
        const probe = source.cloneNode(true);
        probe.style.setProperty('display', 'none', 'important');
        probe.setAttribute('aria-hidden', 'true');
        probe.setAttribute('data-petedu-color-probe', '');
        const views = { 2: 'danger', 3: 'severe-warning', 4: 'warning', 5: 'success' };
        const viewClasses = [...probe.classList].filter(name => name.startsWith('estimate_view_'));
        probe.classList.remove(...viewClasses);
        source.parentElement.append(probe);
        try {
          for (const [grade, view] of Object.entries(views)) {
            probe.classList.add(`estimate_view_${view}`);
            colors[grade] = getComputedStyle(probe.querySelector('.estimate__value')).color;
            probe.classList.remove(`estimate_view_${view}`);
          }
        } finally {
          probe.remove();
        }
        cached = { signature, colors };
        paletteCache.set(grid, cached);
      }
      colors = { ...cached.colors };
    }
    // Prefer the actual rendered color whenever that grade is present.
    for (const value of values) {
      const grade = Number(value.textContent.trim());
      colors[grade] = getComputedStyle(value).color;
    }
    colors[1] ??= colors[2];
    return colors;
  }

  function average(row) {
    let sum = 0;
    let count = 0;
    for (const value of row.querySelectorAll(valueSelector)) {
      // Tooltips may repeat the grade; read only the actual values in the grid.
      if (value.closest('v-tooltip, v-dialog')) continue;
      const text = value.textContent.trim();
      if (!/^\d+(?:[.,]\d+)?$/.test(text)) continue;
      const number = Number(text.replace(',', '.'));
      if (!Number.isFinite(number)) continue;
      sum += number;
      count++;
    }
    return { mean: count ? sum / count : null, count };
  }

  function roundedGrade(mean) {
    const whole = Math.floor(mean);
    // Form the cutoff in hundredths so binary addition cannot move an exact tie.
    const cutoff = (whole * 100 + Math.round(roundingThreshold * 100)) / 100;
    return mean > whole && mean >= cutoff ? whole + 1 : whole;
  }

  function setAttribute(element, name, value) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }

  function update() {
    queued = null;
    const retained = new Set();
    if (onGrades()) {
      for (const grid of document.querySelectorAll('.date-grid')) {
        // The portal uses separate, aligned tables for subject names, daily
        // grades, and totals. Only the middle table contributes to the mean.
        const names = grid.querySelector('.date-grid__container_position_left .date-grid__table');
        const grades = grid.querySelector('.date-grid__container_position_middle .date-grid__table');
        if (!names || !grades) continue;
        const subjects = [...names.rows].flatMap(row =>
          [...row.cells].filter(cell => cell.matches(subjectSelector)));
        const rows = [...grades.rows].filter(row =>
          !row.closest('thead, tfoot') &&
          !row.matches('.date-grid__row_footer_true') &&
          !row.querySelector('feature-total-cell') &&
          [...row.cells].some(cell => cell.matches('td.date-grid__cell_type_estimate')));
        // Wait for Angular to finish replacing the matching rows.
        if (subjects.length !== rows.length) continue;
        const palette = gradePalette(grid);
        subjects.forEach((subject, index) => {
          const { mean, count } = average(rows[index]);
          let label = '—';
          let color = '#63737a';
          if (mean !== null) {
            const grade = roundedGrade(mean);
            label = `${format.format(mean)} (${grade})`;
            color = palette[Math.min(5, Math.max(1, grade))] ?? color;
          }
          setAttribute(subject, averageAttribute, label);
          setAttribute(subject, countAttribute, String(count));
          if (subject.style.getPropertyValue('--petedu-average-color') !== color) {
            subject.style.setProperty('--petedu-average-color', color);
          }
          retained.add(subject);
        });
      }
    }
    for (const subject of annotated) {
      if (retained.has(subject)) continue;
      subject.removeAttribute(averageAttribute);
      subject.removeAttribute(countAttribute);
      subject.style.removeProperty('--petedu-average-color');
    }
    annotated = retained;
  }

  function queueUpdate() {
    if (queued === null) queued = window.setTimeout(update, 60);
  }

  function setRoundingThreshold(value) {
    roundingThreshold = gradeRounding.validThreshold(value) ? value : gradeRounding.defaultThreshold;
    queueUpdate();
  }

  let receivedThresholdChange = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[gradeRounding.key]) return;
    receivedThresholdChange = true;
    setRoundingThreshold(changes[gradeRounding.key].newValue);
  });
  chrome.storage.local.get(gradeRounding.key).then(settings => {
    if (!receivedThresholdChange) setRoundingThreshold(settings[gradeRounding.key]);
  }, () => {});

  // Own data attributes do not trigger this observer, avoiding a render loop.
  new MutationObserver(records => {
    const changedStyles = records.some(record => {
      const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      return target?.closest('style') ||
        (record.type === 'attributes' && record.attributeName === 'class' &&
          !target?.closest('[data-petedu-color-probe]')) ||
        [...record.addedNodes, ...record.removedNodes].some(node =>
          node.nodeType === Node.ELEMENT_NODE && node.matches('style, link[rel="stylesheet"]'));
    });
    if (changedStyles) paletteCache = new WeakMap();
    queueUpdate();
  }).observe(document.documentElement, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['class', 'hidden', 'title']
  });
  window.addEventListener('popstate', queueUpdate);
  window.addEventListener('hashchange', queueUpdate);
  // Also handle SPA route changes that leave the same DOM in place.
  window.setInterval(queueUpdate, 1800);
  queueUpdate();
})();
