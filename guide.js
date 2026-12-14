/* ============================================================
   Adventure guide (guide.html) — checklist persistence.
   Pure vanilla, no dependencies (same pattern as the other
   deferred page scripts):
   - Each step's checkbox is remembered in this browser
     (localStorage, key below) and the step's card dims when
     its box is ticked.
   - The progress line above the checklist (#guideProgress)
     counts the ticks; it updates live (aria-live="polite").
   - Storage failures (private mode, sandboxed frames) never
     break the page: the boxes still work, they just are not
     remembered.
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'apace-guide-checklist-v1';

  var boxes = Array.prototype.slice.call(document.querySelectorAll('.guide-check'));
  if (!boxes.length) return;
  var progress = document.getElementById('guideProgress');

  function stepOf(box) {
    return (box.closest && box.closest('.guide-step')) || null;
  }

  function applyState(box, on) {
    box.checked = on;
    var step = stepOf(box);
    if (step) step.classList.toggle('done', on);
  }

  function load() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }
    boxes.forEach(function (box) {
      var on = Object.prototype.hasOwnProperty.call(saved, box.id);
      applyState(box, on);
    });
  }

  function save() {
    var out = {};
    boxes.forEach(function (box) { if (box.checked) { out[box.id] = 1; } });
    try { localStorage.setItem(KEY, JSON.stringify(out)); } catch (e) {}
  }

  function updateProgress() {
    if (!progress) return;
    var done = boxes.filter(function (b) { return b.checked; }).length;
    progress.innerHTML = '<strong>' + done + '</strong> of <strong>' + boxes.length +
      '</strong> steps checked &mdash; your ticks are saved in this browser.';
  }

  boxes.forEach(function (box) {
    box.addEventListener('change', function () {
      applyState(box, box.checked);
      save();
      updateProgress();
    });
  });

  load();
  updateProgress();
})();
