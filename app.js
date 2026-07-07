var MAX_TOPICS = 8;
var MIN_TOPICS = 2;

var PALETTE = ["#c45c6a", "#5b8f8f", "#d4a03c", "#6b5b95", "#3d7a78", "#b85d3c", "#5a7abf", "#8b6e4e"];

function labelFill(originalIndex) {
  return originalIndex === 2 ? "#1a1520" : "#faf8f5";
}

// originalTopics[i] is topic text for permanent number (i+1). This never reorders during a round.
var originalTopics = [];
// remainingIndices holds the originalTopics indices still on the wheel, e.g. [0,2,3] means
// numbers 1, 3, 4 are still in play — accepting one removes only that number, others keep their number.
var remainingIndices = [];

var currentAngle = 0;
var spinning = false;
var lastRevealedSlot = -1; // position within remainingIndices that was last landed on
var lastLandedOriginalIndex = -1; // original topic index landed on last spin — excluded from the next spin

// ── DOM refs ──

var setupScreen = document.getElementById("setupScreen");
var wheelScreen = document.getElementById("wheelScreen");
var topicList = document.getElementById("topicList");
var addTopicBtn = document.getElementById("addTopicBtn");
var startBtn = document.getElementById("startBtn");
var topicCountEl = document.getElementById("topicCount");

var canvas = document.getElementById("wheel");
var ctx = canvas.getContext("2d");
var spinBtn = document.getElementById("spinBtn");
var wheelWrap = document.getElementById("wheelWrap");
var revealPanel = document.getElementById("revealPanel");
var pickedNumberEl = document.getElementById("pickedNumber");
var topicTitleEl = document.getElementById("topicTitle");
var acceptBtn = document.getElementById("acceptBtn");
var skipBtn = document.getElementById("skipBtn");
var donePanel = document.getElementById("donePanel");
var resetBtn = document.getElementById("resetBtn");

var editTopicsBtn = document.getElementById("editTopicsBtn");
var editModal = document.getElementById("editModal");
var editFields = document.getElementById("editFields");
var editCancel = document.getElementById("editCancel");
var editSave = document.getElementById("editSave");

var resetWheelBtn = document.getElementById("resetWheelBtn");
var restartSetupBtn = document.getElementById("restartSetupBtn");

var dpr = Math.min(window.devicePixelRatio || 1, 2);
var size = 420;
canvas.width = size * dpr;
canvas.height = size * dpr;
ctx.scale(dpr, dpr);

// ── Persistence ──
// "original" = the full list entered at setup, kept untouched for the whole round (backup/restore).
// "remaining" = which original numbers are still on the wheel.

function saveOriginalTopics() {
  localStorage.setItem("spinwheel_original_topics", JSON.stringify(originalTopics));
}

function loadOriginalTopics() {
  try {
    var stored = localStorage.getItem("spinwheel_original_topics");
    if (stored) {
      var parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length >= MIN_TOPICS && parsed.length <= MAX_TOPICS) {
        return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function saveRemainingIndices() {
  localStorage.setItem("spinwheel_remaining_indices", JSON.stringify(remainingIndices));
}

// ── Setup Screen ──

function createTopicRow(value, index) {
  var row = document.createElement("div");
  row.className = "topic-row";

  var num = document.createElement("span");
  num.className = "topic-row__num";
  num.textContent = index + 1;

  var input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Enter topic " + (index + 1) + "...";
  input.value = value || "";
  input.addEventListener("input", validateSetup);

  var removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "topic-row__remove";
  removeBtn.innerHTML = "&times;";
  removeBtn.title = "Remove";
  removeBtn.addEventListener("click", function () {
    row.remove();
    renumberRows();
    validateSetup();
  });

  row.appendChild(num);
  row.appendChild(input);
  row.appendChild(removeBtn);
  return row;
}

function renumberRows() {
  var rows = topicList.querySelectorAll(".topic-row");
  for (var i = 0; i < rows.length; i++) {
    rows[i].querySelector(".topic-row__num").textContent = i + 1;
    rows[i].querySelector("input").placeholder = "Enter topic " + (i + 1) + "...";
  }
}

function validateSetup() {
  var rows = topicList.querySelectorAll(".topic-row");
  var filledCount = 0;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].querySelector("input").value.trim()) filledCount++;
  }

  startBtn.disabled = filledCount < MIN_TOPICS || filledCount < rows.length;
  addTopicBtn.disabled = rows.length >= MAX_TOPICS;

  // hide remove buttons if at minimum
  var removeBtns = topicList.querySelectorAll(".topic-row__remove");
  for (var j = 0; j < removeBtns.length; j++) {
    removeBtns[j].style.visibility = rows.length <= MIN_TOPICS ? "hidden" : "visible";
  }
}

function addTopicRow(value) {
  var rows = topicList.querySelectorAll(".topic-row");
  if (rows.length >= MAX_TOPICS) return;
  var row = createTopicRow(value || "", rows.length);
  topicList.appendChild(row);
  validateSetup();
  if (!value) row.querySelector("input").focus();
}

addTopicBtn.addEventListener("click", function () {
  addTopicRow("");
});

startBtn.addEventListener("click", function () {
  var rows = topicList.querySelectorAll(".topic-row");
  var entered = [];
  for (var i = 0; i < rows.length; i++) {
    var val = rows[i].querySelector("input").value.trim();
    if (val) entered.push(val);
  }
  if (entered.length < MIN_TOPICS) return;

  originalTopics = entered.slice();
  remainingIndices = originalTopics.map(function (_, i) { return i; });
  saveOriginalTopics();
  saveRemainingIndices();

  currentAngle = 0;
  canvas.style.transform = "rotate(0deg)";
  showWheelScreen();
});

function initSetup() {
  topicList.innerHTML = "";
  var saved = (originalTopics.length ? originalTopics : loadOriginalTopics());
  if (saved && saved.length) {
    for (var i = 0; i < saved.length; i++) {
      addTopicRow(saved[i]);
    }
  } else {
    addTopicRow("");
    addTopicRow("");
  }
  validateSetup();
}

// ── Wheel Screen ──

function showWheelScreen() {
  setupScreen.hidden = true;
  wheelScreen.hidden = false;
  revealPanel.hidden = true;
  donePanel.hidden = true;
  lastRevealedSlot = -1;
  lastLandedOriginalIndex = -1;
  updateTopicCount();
  drawWheel();
}

function updateTopicCount() {
  var n = remainingIndices.length;
  topicCountEl.textContent = n + " topic" + (n === 1 ? "" : "s") + " remaining";
}

// ── Wheel Drawing ──
// Each slot on the wheel keeps the PERMANENT number/color of its original topic,
// so accepting one topic never renumbers or recolors the others.

function drawWheel() {
  var count = remainingIndices.length;
  if (count === 0) return;

  var r = size / 2;
  var cx = r;
  var cy = r;
  var sliceRad = (2 * Math.PI) / count;

  ctx.clearRect(0, 0, size, size);

  for (var slot = 0; slot < count; slot++) {
    var originalIndex = remainingIndices[slot];
    var centerAngle = -Math.PI / 2 + slot * sliceRad;
    var startAngle = centerAngle - sliceRad / 2;
    var endAngle = centerAngle + sliceRad / 2;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r - 4, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = PALETTE[originalIndex % PALETTE.length];
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();

    var textDist = r * (count <= 3 ? 0.55 : 0.62);
    var textX = cx + textDist * Math.cos(centerAngle);
    var textY = cy + textDist * Math.sin(centerAngle);
    var fontSize = count <= 4 ? 44 : count <= 6 ? 40 : 34;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = labelFill(originalIndex);
    ctx.font = "800 " + fontSize + 'px "Outfit", system-ui, sans-serif';
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    ctx.fillText(String(originalIndex + 1), textX, textY);
    ctx.shadowBlur = 0;
    ctx.restore();
  }
}

function easeOutCubic(t) {
  return 1 - (1 - t) * (1 - t) * (1 - t);
}

// ── Spin ──

function spin() {
  if (spinning) return;
  if (remainingIndices.length === 0) return;

  spinning = true;
  spinBtn.disabled = true;
  revealPanel.hidden = true;

  var count = remainingIndices.length;
  var sliceDeg = 360 / count;

  var candidateSlots = [];
  for (var s = 0; s < count; s++) {
    if (remainingIndices[s] !== lastLandedOriginalIndex) candidateSlots.push(s);
  }
  if (candidateSlots.length === 0) {
    // only one topic left on the wheel — repeating it is unavoidable
    for (var k = 0; k < count; k++) candidateSlots.push(k);
  }
  var targetSlot = candidateSlots[Math.floor(Math.random() * candidateSlots.length)];

  var landingAngle = (360 - targetSlot * sliceDeg) % 360;

  var fullSpins = 5 + Math.floor(Math.random() * 3);
  var currentMod = ((currentAngle % 360) + 360) % 360;
  var delta = landingAngle - currentMod;
  if (delta <= 0) delta += 360;
  var totalRotation = currentAngle + fullSpins * 360 + delta;

  var duration = 4800;
  var startTime = performance.now();
  var startAngleVal = currentAngle;

  function frame(now) {
    var t = Math.min(1, (now - startTime) / duration);
    var eased = easeOutCubic(t);
    currentAngle = startAngleVal + (totalRotation - startAngleVal) * eased;
    canvas.style.transform = "rotate(" + currentAngle + "deg)";

    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      currentAngle = totalRotation;
      canvas.style.transform = "rotate(" + totalRotation + "deg)";
      spinning = false;
      spinBtn.disabled = false;
      lastRevealedSlot = targetSlot;
      lastLandedOriginalIndex = remainingIndices[targetSlot];
      showReveal(targetSlot);
    }
  }

  requestAnimationFrame(frame);
}

function showReveal(slot) {
  var originalIndex = remainingIndices[slot];
  pickedNumberEl.textContent = String(originalIndex + 1);
  topicTitleEl.textContent = originalTopics[originalIndex] || "Topic " + (originalIndex + 1);
  revealPanel.hidden = false;
  revealPanel.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ── Accept / Skip ──

acceptBtn.addEventListener("click", function () {
  if (lastRevealedSlot < 0 || lastRevealedSlot >= remainingIndices.length) return;

  remainingIndices.splice(lastRevealedSlot, 1);
  saveRemainingIndices();
  revealPanel.hidden = true;
  lastRevealedSlot = -1;

  if (remainingIndices.length === 0) {
    wheelWrap.style.display = "none";
    spinBtn.style.display = "none";
    donePanel.hidden = false;
    donePanel.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  currentAngle = 0;
  canvas.style.transform = "rotate(0deg)";
  updateTopicCount();

  wheelWrap.classList.add("shrink");
  setTimeout(function () {
    drawWheel();
    wheelWrap.classList.remove("shrink");
  }, 250);
});

skipBtn.addEventListener("click", function () {
  revealPanel.hidden = true;
  lastRevealedSlot = -1;
});

// ── Done / Restart Setup / Reset Wheel ──

function goToSetup() {
  wheelScreen.hidden = true;
  setupScreen.hidden = false;
  donePanel.hidden = true;
  wheelWrap.style.display = "";
  spinBtn.style.display = "";
  initSetup();
}

resetBtn.addEventListener("click", goToSetup);

restartSetupBtn.addEventListener("click", function () {
  var ok = window.confirm("Go back to setup? You'll see all your topics again to edit or reuse.");
  if (!ok) return;
  goToSetup();
});

resetWheelBtn.addEventListener("click", function () {
  if (originalTopics.length === 0) return;
  var ok = window.confirm(
    "Reset the wheel back to all " + originalTopics.length + " original topics?\n\nAny topics already accepted in this round will return to the wheel."
  );
  if (!ok) return;

  remainingIndices = originalTopics.map(function (_, i) { return i; });
  saveRemainingIndices();

  revealPanel.hidden = true;
  donePanel.hidden = true;
  wheelWrap.style.display = "";
  spinBtn.style.display = "";
  lastRevealedSlot = -1;
  lastLandedOriginalIndex = -1;
  currentAngle = 0;
  canvas.style.transform = "rotate(0deg)";
  updateTopicCount();
  drawWheel();
});

// ── Edit Modal (masked inputs) ──
// Edits go straight to originalTopics — a topic's number always maps to the same text.

var EYE_OPEN = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.4"/></svg>';
var EYE_CLOSED = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" stroke="currentColor" stroke-width="1.4"/><line x1="2" y1="2" x2="14" y2="14" stroke="currentColor" stroke-width="1.4"/></svg>';

function openEditModal() {
  editFields.innerHTML = "";
  for (var slot = 0; slot < remainingIndices.length; slot++) {
    (function (originalIndex) {
      var row = document.createElement("div");
      row.className = "masked-field";

      var label = document.createElement("span");
      label.className = "masked-field__label";
      label.textContent = originalIndex + 1;

      var input = document.createElement("input");
      input.type = "password";
      input.value = originalTopics[originalIndex] || "";
      input.dataset.index = originalIndex;
      input.setAttribute("autocomplete", "off");

      var peekBtn = document.createElement("button");
      peekBtn.type = "button";
      peekBtn.className = "masked-field__peek";
      peekBtn.innerHTML = EYE_OPEN;
      peekBtn.title = "Hold to peek";
      peekBtn.setAttribute("aria-label", "Peek at topic " + (originalIndex + 1));

      peekBtn.addEventListener("mousedown", function () {
        input.type = "text";
        peekBtn.innerHTML = EYE_CLOSED;
      });
      peekBtn.addEventListener("mouseup", function () {
        input.type = "password";
        peekBtn.innerHTML = EYE_OPEN;
      });
      peekBtn.addEventListener("mouseleave", function () {
        input.type = "password";
        peekBtn.innerHTML = EYE_OPEN;
      });
      peekBtn.addEventListener("touchstart", function (e) {
        e.preventDefault();
        input.type = "text";
        peekBtn.innerHTML = EYE_CLOSED;
      });
      peekBtn.addEventListener("touchend", function () {
        input.type = "password";
        peekBtn.innerHTML = EYE_OPEN;
      });

      row.appendChild(label);
      row.appendChild(input);
      row.appendChild(peekBtn);
      editFields.appendChild(row);
    })(remainingIndices[slot]);
  }

  editModal.hidden = false;
}

function closeEditModal() {
  editModal.hidden = true;
}

function saveEditedTopics() {
  var inputs = editFields.querySelectorAll("input");
  for (var i = 0; i < inputs.length; i++) {
    var idx = parseInt(inputs[i].dataset.index);
    var val = inputs[i].value.trim();
    if (val && idx >= 0 && idx < originalTopics.length) {
      originalTopics[idx] = val;
    }
  }
  saveOriginalTopics();
  closeEditModal();
}

editTopicsBtn.addEventListener("click", openEditModal);
editCancel.addEventListener("click", closeEditModal);
editSave.addEventListener("click", saveEditedTopics);

editModal.addEventListener("click", function (e) {
  if (e.target === editModal) closeEditModal();
});

// ── Init ──

spinBtn.addEventListener("click", spin);

document.fonts.ready.then(function () {
  drawWheel();
});
drawWheel();
initSetup();
