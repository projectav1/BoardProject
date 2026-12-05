import { t, locale } from "./fairy-i18n.mjs";

const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });

function frameCount(seconds, rate) {
  const frames = seconds * rate;
  const closest = Math.round(frames);
  return Math.min(Number.MAX_SAFE_INTEGER, closest > 0 && Math.abs(closest - frames) < 1e-7 ? closest : Math.ceil(frames));
}

export function createTransitionStrip({ element, options, button, setSample, draw,
  requestFrame = (callback) => requestAnimationFrame(callback), cancelFrame = (id) => cancelAnimationFrame(id),
  now = () => performance.now() }) {
  let entries = new Map();
  let transition;
  let reversed = false;
  let time = 0;
  let rangeEnd = 0;
  let applied = false;
  let clock;
  let animationFrame;
  let queued = false;
  let drawing = false;

  const select = options([], "", t("Geçiş", "Transition"));
  const direction = options([["forward", t("İleri", "Forward")], ["reverse", t("Ters", "Reverse")]],
    "forward", t("Geçiş yönü", "Transition direction"));
  const slider = element("input", "transition-frame");
  slider.id = "transition-frame";
  slider.type = "range";
  slider.min = "0";
  slider.step = "1";
  slider.setAttribute("aria-label", t("Geçiş karesi", "Transition frame"));
  const readout = element("output", "muted transition-readout");
  readout.setAttribute("for", slider.id);
  readout.setAttribute("aria-live", "off");
  const play = button(t("Geçişi oynat", "Play transition"), () => clock ? pause() : start(), null, "quiet");
  const restart = button(t("Baştan oynat", "Restart transition"), () => start(true), "undo", "quiet");
  const clear = button(t("Geçiş önizlemesini temizle", "Clear transition preview"), () => {
    pause({ clearPreview: true });
    time = 0;
    rangeEnd = initialEnd(transition);
    sync();
    requestDraw();
  }, "close", "icon");
  const controls = element("div", "transition-strip");
  controls.append(select, direction, play, restart, slider, readout, clear);

  function selectedDuration(model) {
    return (reversed ? model?.reverseDuration ?? model?.duration : model?.duration) ?? 0;
  }

  function selectedFiniteDuration(model) {
    return (reversed ? model?.reverseFiniteDuration ?? model?.finiteDuration : model?.finiteDuration) ?? 0;
  }

  function playable() {
    return Boolean(transition && (transition.items?.length || selectedDuration(transition) > 0));
  }

  function initialEnd(model) {
    const duration = selectedDuration(model);
    return duration === Infinity ? Math.max(selectedFiniteDuration(model), 1 / model.frameRate) : duration;
  }

  function sync() {
    const rate = transition?.frameRate ?? 1;
    const limit = frameCount(rangeEnd, rate);
    const currentFrame = time > 0 && time >= rangeEnd ? limit : Math.round(time * rate);
    slider.max = String(limit);
    slider.value = String(currentFrame);
    slider.disabled = !limit;
    select.disabled = !entries.size;
    direction.value = reversed ? "reverse" : "forward";
    direction.disabled = play.disabled = restart.disabled = !playable();
    clear.disabled = !applied;
    play.textContent = clock ? t("Geçişi duraklat", "Pause transition") : t("Geçişi oynat", "Play transition");
    const frames = `${number.format(time * rate)} / ${number.format(rangeEnd * rate)}`;
    const seconds = `${number.format(time)} / ${number.format(rangeEnd)}`;
    const fps = `${number.format(rate)} FPS`;
    const label = transition ? t(`${frames} kare · ${seconds} sn · ${fps}`, `${frames} frames · ${seconds} s · ${fps}`) +
      (selectedDuration(transition) === Infinity ? t(" · Döngülü", " · Looping") : "") : "";
    slider.setAttribute("aria-valuetext", label);
    readout.textContent = label;
  }

  function requestDraw() {
    queued = true;
    if (drawing) return;
    drawing = true;
    void (async () => {
      try {
        while (queued) {
          queued = false;
          await draw();
        }
      } finally {
        drawing = false;
      }
    })().catch(() => pause());
  }

  function publish(redraw = true) {
    if (!transition) return;
    applied = true;
    setSample({ name: transition.name, time, ...(reversed && { reverse: true }) });
    sync();
    if (redraw) requestDraw();
  }

  function pause({ clearPreview = false, reset = false } = {}) {
    if (animationFrame !== undefined) cancelFrame(animationFrame);
    animationFrame = clock = undefined;
    if (clearPreview || reset) {
      queued = false;
      applied = false;
      setSample(undefined);
    }
    if (reset) {
      transition = undefined;
      reversed = false;
      time = rangeEnd = 0;
    }
    sync();
  }

  function tick(timestamp) {
    animationFrame = undefined;
    if (!clock || !transition) return;
    const { frameRate } = transition;
    const duration = selectedDuration(transition);
    const position = clock.offset + Math.max(0, timestamp - clock.start) / 1000;
    const ended = position >= duration;
    const next = ended ? duration : Math.max(time, Math.floor(position * frameRate + 1e-7) / frameRate);
    if (duration === Infinity && next > rangeEnd) {
      const window = initialEnd(transition);
      rangeEnd = Math.ceil(next / window) * window;
    }
    if (ended) pause();
    if (next !== time) {
      time = next;
      publish();
    }
    if (clock) animationFrame = requestFrame(tick);
  }

  function start(fromBeginning = false) {
    if (!playable()) return;
    pause();
    const duration = selectedDuration(transition);
    if (fromBeginning || time >= duration) {
      time = 0;
      rangeEnd = initialEnd(transition);
    }
    if (duration > 0) clock = { start: now(), offset: time };
    publish();
    if (clock) animationFrame = requestFrame(tick);
  }

  function choose(model, preserveTime) {
    pause();
    transition = model;
    rangeEnd = initialEnd(model);
    if (!preserveTime || !model) time = 0;
    else if (selectedDuration(model) === Infinity && time > rangeEnd) rangeEnd = Math.ceil(time / rangeEnd) * rangeEnd;
    else time = Math.min(time, rangeEnd);
  }

  select.addEventListener("change", () => {
    const selected = entries.get(select.value);
    if (!selected) return;
    choose(selected, false);
    publish();
  });
  direction.addEventListener("change", () => {
    reversed = direction.value === "reverse";
    choose(transition, false);
    publish();
  });
  slider.addEventListener("pointerdown", () => { if (clock) pause(); });
  slider.addEventListener("input", () => {
    if (!transition || slider.disabled) return;
    const frame = Number(slider.value);
    pause();
    time = frame >= frameCount(rangeEnd, transition.frameRate) ? rangeEnd : frame / transition.frameRate;
    publish();
  });

  function setTransitions(transitions, { activate = false, name } = {}) {
    const next = new Map();
    for (const model of transitions) if (model.name && !next.has(model.name)) next.set(model.name, model);
    const previousNames = [...entries.keys()];
    const names = [...next.keys()];
    if (previousNames.length !== names.length || previousNames.some((name, index) => name !== names[index])) {
      const items = names.map((name) => Object.assign(element("option", "", name), { value: name }));
      select.replaceChildren(...items);
    }
    entries = next;
    const previous = transition;
    const renamed = previous?.key && entries.size === previousNames.length ? [...entries.values()].find(({ key }) => key === previous.key) : undefined;
    const model = entries.get(name) ?? entries.get(previous?.name) ?? renamed ?? entries.values().next().value;
    const changed = previous?.name !== model?.name || previous?.frameRate !== model?.frameRate ||
      selectedDuration(previous) !== selectedDuration(model) || selectedFiniteDuration(previous) !== selectedFiniteDuration(model);
    if (changed) choose(model, previous?.name === model?.name || model === renamed);
    else transition = model;
    select.value = transition?.name ?? "";
    if (activate && transition) publish();
    else if (applied && changed) {
      if (transition) publish(false);
      else pause({ clearPreview: true });
    }
    sync();
    return Boolean(transition);
  }

  function captureView() {
    return transition && { name: transition.name, time, reverse: reversed, applied };
  }

  function restoreView(view) {
    const model = entries.get(view.name);
    reversed = Boolean(model && view.reverse);
    time = model && Number.isFinite(view.time) ? Math.max(0, view.time) : 0;
    choose(model ?? transition, true);
    select.value = transition?.name ?? "";
    if (model && view.applied) publish(false);
    else pause({ clearPreview: true });
  }

  return { element: controls, setTransitions, pause, captureView, restoreView };
}
