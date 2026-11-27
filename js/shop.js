// The video shop: the tapes on the two project shelves, the television that plays them, the card with their notes,
// and a few small things around the page. Everything it shows is read from index.html, so tapes are added and edited there
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const tv = $('tv');
  const vcr = $('vcr');
  const video = $('tv-video');
  const image = $('tv-image');
  const slots = Array.from(document.querySelectorAll('.tape-slot'));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Cassettes drop into place as they scroll into view

  if (!reducedMotion) {
    let waiting = Array.from(document.querySelectorAll('.tapes li'));
    const check = () => {
      waiting = waiting.filter((item) => {
        if (item.getBoundingClientRect().top > window.innerHeight * 0.94) return true;
        item.classList.add('is-in');
        return false;
      });
      if (!waiting.length) window.removeEventListener('scroll', check);
    };
    waiting.forEach((item, index) => {
      item.classList.add('reveal');
      item.style.transitionDelay = (index % 4) * 70 + 'ms';
    });
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    check();
  }

  // ---- The date stamp in the corner of the hero, the way a camcorder burns it into the tape

  const stamp = $('hero-stamp');
  if (stamp) {
    const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const tick = () => {
      const now = new Date();
      const hour = now.getHours();
      stamp.textContent = (hour < 12 ? 'AM ' : 'PM ') + (((hour + 11) % 12) + 1) + ':' + String(now.getMinutes()).padStart(2, '0') + '\n' + MONTHS[now.getMonth()] + '. ' + now.getDate() + ' ' + now.getFullYear();
    };
    tick();
    setInterval(tick, 10000);
  }

  const year = $('year');
  if (year) year.textContent = new Date().getFullYear();

  if (!tv || !vcr || !slots.length) return;

  // ---- The tapes, as written in index.html

  const tapes = slots.map((slot) => ({
    slot,
    button: slot.querySelector('.cassette'),
    notes: slot.querySelector('.tape-notes'),
    label: slot.querySelector('.cassette__title').textContent,
    kind: slot.dataset.kind,
    media: slot.dataset.media,
    fallback: slot.dataset.fallback,
    poster: slot.dataset.poster || slot.dataset.media,
  }));

  const state = { index: -1, playing: false, elapsed: 0, startedAt: 0, insertedAt: 0, mode: 'Stop', sound: false, turn: 0 };

  // ---- Sounds, made on the spot so there are no files to load. Off until the visitor turns them on

  const sounds = (function () {
    let context = null;

    function audio() {
      if (!state.sound) return null;
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!context && Audio) context = new Audio();
      if (context && context.state === 'suspended') context.resume();
      return context;
    }

    function hiss(length, frequency, level, type) {
      const ac = audio();
      if (!ac) return;
      const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * length), ac.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const source = ac.createBufferSource();
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      source.buffer = buffer;
      filter.type = type || 'bandpass';
      filter.frequency.value = frequency;
      gain.gain.setValueAtTime(level, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + length);
      source.connect(filter).connect(gain).connect(ac.destination);
      source.start();
    }

    function thump(frequency, length, level) {
      const ac = audio();
      if (!ac) return;
      const tone = ac.createOscillator();
      const gain = ac.createGain();
      tone.frequency.setValueAtTime(frequency, ac.currentTime);
      tone.frequency.exponentialRampToValueAtTime(40, ac.currentTime + length);
      gain.gain.setValueAtTime(level, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + length);
      tone.connect(gain).connect(ac.destination);
      tone.start();
      tone.stop(ac.currentTime + length);
    }

    return {
      insert() {
        thump(95, 0.18, 0.5);
        hiss(0.12, 900, 0.25);
        setTimeout(() => hiss(0.42, 3200, 0.1, 'highpass'), 110);
      },
      eject() {
        hiss(0.22, 500, 0.3);
        thump(70, 0.22, 0.4);
      },
      click() {
        hiss(0.03, 2600, 0.2, 'highpass');
      },
    };
  })();

  // ---- What the television and the VCR say

  function timecode(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    return Math.floor(whole / 3600) + ':' + String(Math.floor(whole / 60) % 60).padStart(2, '0') + ':' + String(whole % 60).padStart(2, '0');
  }

  function seconds() {
    const tape = tapes[state.index];
    if (!tape) return 0;
    if (tape.kind === 'video' && !video.hidden) return video.currentTime;
    return state.playing ? (performance.now() - state.startedAt) / 1000 : state.elapsed;
  }

  function showClock() {
    const time = timecode(seconds());
    $('osd-time').textContent = time;
    $('vcr-display').textContent = state.mode.toUpperCase() + ' ' + time;
  }

  let quiet = 0;

  // The words on the screen fade a few seconds into playing, the way a VCR's do
  function showWords() {
    tv.classList.remove('is-quiet');
    clearTimeout(quiet);
    if (state.playing) quiet = setTimeout(() => tv.classList.add('is-quiet'), 3500);
  }

  function setMode(mode) {
    state.mode = mode;
    $('osd-mode').textContent = mode;
    $('button-play').querySelector('use').setAttribute('href', state.playing ? '#icon-pause' : '#icon-play');
    $('button-play').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    showClock();
    showWords();
  }

  // ---- A burst of static between tapes

  const noise = $('tv-static');
  const noiseContext = noise.getContext('2d');
  const noisePixels = noiseContext.createImageData(noise.width, noise.height);

  function drawStatic() {
    const data = noisePixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const grey = Math.random() * 255;
      data[i] = data[i + 1] = data[i + 2] = grey;
      data[i + 3] = 255;
    }
    noiseContext.putImageData(noisePixels, 0, 0);
  }

  function tune(then) {
    if (reducedMotion) {
      then();
      return;
    }
    const until = performance.now() + 420;
    tv.classList.add('is-tuning');
    (function step() {
      drawStatic();
      if (performance.now() < until) requestAnimationFrame(step);
      else {
        tv.classList.remove('is-tuning');
        then();
      }
    })();
  }

  // ---- Playing

  function showStill(source) {
    video.hidden = true;
    image.hidden = false;
    if (image.getAttribute('src') !== source) image.src = source;
  }

  function stopPicture() {
    video.pause();
    if (video.dataset.source) {
      video.removeAttribute('src');
      video.dataset.source = '';
      video.load();
    }
  }

  function play() {
    const tape = tapes[state.index];
    if (!tape) return;
    state.playing = true;
    state.startedAt = performance.now() - state.elapsed * 1000;
    tv.classList.remove('can-start');
    if (tape.kind === 'video') {
      if (video.dataset.source !== tape.media) {
        video.dataset.source = tape.media;
        video.src = tape.media;
      }
      video.muted = !state.sound;
      video.play().catch(() => {});
      setMode('Play');
    } else if (tape.kind === 'gif') {
      showStill(tape.media);
      setMode('Play');
    } else {
      setMode('Still');
    }
  }

  function pause() {
    const tape = tapes[state.index];
    if (!tape) return;
    state.elapsed = seconds();
    state.playing = false;
    if (tape.kind === 'video') video.pause();
    if (tape.kind === 'gif') showStill(tape.poster);
    tv.classList.add('can-start');
    setMode('Pause');
  }

  // The poster stays up until the video really has a picture to show
  video.addEventListener('playing', () => {
    video.hidden = false;
    image.hidden = true;
  });

  // If a video cannot be played, show what the tape names as its stand-in
  video.addEventListener('error', () => {
    const tape = tapes[state.index];
    if (!tape || tape.kind !== 'video' || !video.dataset.source) return;
    video.dataset.source = '';
    showStill(tape.fallback || tape.poster);
  });

  function insert(index, options) {
    const { start = true, quick = false, quiet: silent = false } = options || {};
    index = (index + tapes.length) % tapes.length;
    const tape = tapes[index];
    const turn = ++state.turn;

    stopPicture();
    state.index = index;
    state.playing = false;
    state.elapsed = 0;
    state.insertedAt = performance.now();

    tapes.forEach((other, at) => {
      other.slot.classList.toggle('is-playing', at === index);
      other.button.setAttribute('aria-pressed', at === index ? 'true' : 'false');
    });
    $('card-body').replaceChildren(...Array.from(tape.notes.cloneNode(true).childNodes));
    $('card-count').textContent = 'Tape ' + (index + 1) + ' of ' + tapes.length;
    $('osd-channel').textContent = 'CH ' + String(index + 1).padStart(2, '0');
    $('osd-title').textContent = tape.label;
    $('vcr-label').textContent = tape.label;

    tv.classList.remove('is-empty', 'can-start');
    vcr.classList.remove('has-tape');
    void vcr.offsetWidth; // lets the slot animation run again
    vcr.classList.add('has-tape');

    if (!silent) {
      sounds.insert();
      history.replaceState(null, '', '#' + tape.slot.id);
      const box = tv.getBoundingClientRect();
      if (box.top < 0 || box.bottom > window.innerHeight) tv.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }

    const show = () => {
      if (turn !== state.turn) return;
      showStill(tape.poster);
      if (start) play();
      else {
        tv.classList.add('can-start');
        setMode('Pause');
      }
    };
    if (quick) show();
    else tune(show);
  }

  function eject() {
    if (state.index < 0) return;
    state.turn++;
    stopPicture();
    sounds.eject();
    state.index = -1;
    state.playing = false;
    state.elapsed = 0;
    tapes.forEach((tape) => {
      tape.slot.classList.remove('is-playing');
      tape.button.setAttribute('aria-pressed', 'false');
    });
    tv.classList.add('is-empty');
    tv.classList.remove('can-start');
    vcr.classList.remove('has-tape');
    const note = document.createElement('p');
    note.textContent = 'No tape in the player. Pick one from the shelf below.';
    $('card-body').replaceChildren(note);
    $('card-count').textContent = '';
    setMode('Stop');
  }

  function toggle() {
    if (state.index < 0) insert(0);
    else if (state.playing) pause();
    else play();
  }

  function step(by) {
    insert(state.index < 0 ? 0 : state.index + by);
  }

  // ---- Buttons and keys

  tapes.forEach((tape, index) => tape.button.addEventListener('click', () => insert(index)));
  $('tv-start').addEventListener('click', toggle);
  $('button-play').addEventListener('click', () => {
    sounds.click();
    toggle();
  });
  $('button-prev').addEventListener('click', () => step(-1));
  $('button-next').addEventListener('click', () => step(1));
  $('button-eject').addEventListener('click', eject);

  $('toggle-tracking').addEventListener('click', (event) => {
    const clean = tv.classList.toggle('is-clean');
    event.currentTarget.setAttribute('aria-pressed', clean ? 'true' : 'false');
    sounds.click();
  });

  $('toggle-sound').addEventListener('click', (event) => {
    state.sound = !state.sound;
    event.currentTarget.setAttribute('aria-pressed', state.sound ? 'true' : 'false');
    video.muted = !state.sound;
    sounds.click();
  });

  // Left and right change the tape while the player or the shelf has the keyboard
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const inShelf = event.target.closest && event.target.closest('.shelf');
    if (!inShelf && !(event.target.closest && event.target.closest('#player'))) return;
    event.preventDefault();
    step(event.key === 'ArrowRight' ? 1 : -1);
    if (inShelf) tapes[state.index].button.focus();
  });

  setInterval(() => {
    if (state.index >= 0) showClock();
  }, 250);

  // A playing video stops when the television scrolls out of sight, but not while the page is still scrolling to a tape that was just put in
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      const tape = tapes[state.index];
      if (entries[0].isIntersecting || !state.playing || !tape || tape.kind !== 'video') return;
      if (performance.now() - state.insertedAt > 2000) pause();
    }).observe(tv);
  }

  // The page opens with the first tape in the player, or the one named in the address
  const named = tapes.findIndex((tape) => '#' + tape.slot.id === window.location.hash);
  insert(named < 0 ? 0 : named, { start: false, quick: true, quiet: true });
  if (named >= 0) tv.scrollIntoView({ block: 'center' });
})();
