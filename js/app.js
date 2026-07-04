/* ============================================================
   VIRTUAL ENGLISH ADVENTURE LAB — APPLICATION LOGIC
   Vanilla JS, no dependencies, fully offline.
   ============================================================ */

/* ------------------------------------------------------------
   1. STATE MANAGEMENT
   All progress is persisted to localStorage under one key so the
   app can be closed and reopened without losing the student's work.
------------------------------------------------------------ */
const STORAGE_KEY = 'veal_progress_v1';

const defaultState = {
  briefingDone: false,
  procedureDone: false,
  missionDone: false,
  challengeDone: false,
  challengeScore: 0,
  studentName: ''
};

function loadState(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? Object.assign({}, defaultState, JSON.parse(raw)) : Object.assign({}, defaultState);
  }catch(e){
    return Object.assign({}, defaultState);
  }
}
function saveState(){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let state = loadState();

/* ------------------------------------------------------------
   2. NAVIGATION
------------------------------------------------------------ */
const SCREEN_MAP = {
  splash: 'screen-splash',
  home: 'screen-home',
  briefing: 'screen-briefing',
  procedure: 'screen-procedure',
  mission: 'screen-mission',
  challenge: 'screen-challenge',
  achievement: 'screen-achievement',
  certificate: 'screen-certificate',
  developer: 'screen-developer'
};

let currentScreen = 'splash';
let homeWelcomePlayed = false;
let lastNavigationClickAt = 0;
let delayedAudioTimers = [];
let lastSoundPlayedAt = {};

function goto(name){
  if(!SCREEN_MAP[name]) return;
  const previousScreen = currentScreen;
  clearDelayedAudioTimers();
  stopLongAudio();
  Object.values(SCREEN_MAP).forEach(id => {
    document.getElementById(id).classList.remove('active');
  });
  document.getElementById(SCREEN_MAP[name]).classList.add('active');
  currentScreen = name;
  closeAllModals();

  // Screen-specific setup on entry
  if(name === 'home') refreshHomeProgress();
  if(name === 'procedure') renderProcedureTimeline();
  if(name === 'briefing') renderBriefing();
  if(name === 'mission') startMission();
  if(name === 'challenge') startChallenge();
  if(name === 'achievement') renderAchievement(previousScreen !== name);
  if(name === 'certificate') renderCertificate(previousScreen !== name);
  if(previousScreen !== name && Date.now() - lastNavigationClickAt > 120) playPageTransitionSound();
  updateBackgroundMusic();
  if(name === 'home' && previousScreen !== name){
    if(!homeWelcomePlayed){
      homeWelcomePlayed = true;
      playWelcomeScientistSound();
    }else{
      playMissionHomeSound();
    }
  }
}

// Wire up every element with data-goto
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-goto]');
  if(target){
    if(target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    lastNavigationClickAt = Date.now();
    playClickSound();
    goto(target.getAttribute('data-goto'));
  }
});

/* ------------------------------------------------------------
   3. TOAST + DIALOG (reusable notification components)
------------------------------------------------------------ */
function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 2200);
}

function showDialog({icon, title, text, buttonLabel, onClose}){
  const overlay = document.getElementById('dialogOverlay');
  document.getElementById('dialogIcon').textContent = icon || '✅';
  document.getElementById('dialogTitle').textContent = title || 'Nice!';
  document.getElementById('dialogText').textContent = text || '';
  const btn = document.getElementById('dialogClose');
  btn.textContent = buttonLabel || 'Continue';
  overlay.classList.add('active');
  btn.onclick = () => {
    overlay.classList.remove('active');
    if(onClose) onClose();
  };
}

/* ------------------------------------------------------------
   4. SOUND EFFECTS
   Local WAV files keep the app fully offline. Lightweight Web Audio
   tones are kept as a fallback if a browser blocks an audio file.
------------------------------------------------------------ */
let soundOn = true;
let backgroundMusicOn = true;
let audioCtx = null;
let currentMusicKey = null;
let audioUnlocked = false;

const AUDIO_PATH = 'assets/audio/';
const audioFiles = {
  click: 'click-soft.wav',
  pageTransition: 'page-transition.wav',
  modalOpen: 'modal-open.wav',
  modalClose: 'modal-close.wav',
  progressUp: 'progress-up.wav',
  badgeUnlock: 'badge-unlock.wav',
  success: 'success.wav',
  error: 'error-soft.wav',
  completeMission: 'complete-mission.wav',
  dragPick: 'drag-pick.wav',
  dragDrop: 'drag-drop.wav',
  dropCorrect: 'drop-correct.wav',
  dropWrong: 'drop-wrong.wav',
  chemicalPop: 'chemical-pop.wav',
  stirLiquid: 'stir-liquid.wav',
  recordResult: 'record-result.wav',
  stepReveal: 'step-reveal.wav',
  stepComplete: 'step-complete.wav',
  questionShow: 'question-show.wav',
  answerSelect: 'answer-select.wav',
  quizCorrect: 'quiz-correct.wav',
  quizWrong: 'quiz-wrong.wav',
  scoreCount: 'score-count.wav',
  certificateReady: 'certificate-ready.wav',
  finalCelebration: 'final-celebration.wav',
  achievementStar: 'achievement-star.wav',
  ding: 'ding.mp3',
  flipCard: 'flip_card.mp3',
  missionHome: 'mission_home.mp3',
  welcomeScientist: 'welcome-scientist.mp3',
  bgmSplash: 'bgm-splash.wav',
  bgmDeveloper: 'bgm-developer.wav'
};

const audioLibrary = {};

Object.entries(audioFiles).forEach(([key, file]) => {
  const audio = new Audio(AUDIO_PATH + file);
  audio.preload = 'auto';
  audio.volume = key === 'bgmSplash' ? 0.34 : key === 'welcomeScientist' ? 0.82 : key.startsWith('bgm') ? 0.18 : 0.62;
  audio.autoplay = key === 'bgmSplash';
  audio.playsInline = true;
  if(key.startsWith('bgm')) audio.loop = true;
  audioLibrary[key] = audio;
});

const musicByScreen = {
  splash: 'bgmSplash',
  home: null,
  briefing: null,
  procedure: null,
  mission: null,
  challenge: null,
  achievement: null,
  certificate: null,
  developer: 'bgmDeveloper'
};

const soundCooldowns = {
  click: 90,
  pageTransition: 240,
  modalOpen: 220,
  modalClose: 220,
  questionShow: 250,
  answerSelect: 100,
  badgeUnlock: 1600,
  achievementStar: 1600,
  certificateReady: 1600,
  finalCelebration: 2200,
  scoreCount: 1500,
  ding: 180,
  flipCard: 160,
  missionHome: 2500,
  welcomeScientist: 3500
};

function getAudioContext(){
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if(!AudioContextClass) return null;
  if(!audioCtx) audioCtx = new AudioContextClass();
  if(audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playTone(freq, duration = .09, type = 'sine', volume = .05, delay = 0){
  const ctx = getAudioContext();
  if(!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + delay;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + .012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + .02);
}

function playAudioAsset(key, fallback){
  if(!soundOn) return Promise.resolve(false);
  const audio = audioLibrary[key];
  if(!audio){
    if(fallback) fallback();
    return Promise.resolve(false);
  }

  const cooldown = soundCooldowns[key] || 0;
  const now = Date.now();
  if(cooldown && lastSoundPlayedAt[key] && now - lastSoundPlayedAt[key] < cooldown){
    return Promise.resolve(false);
  }
  lastSoundPlayedAt[key] = now;

  audio.pause();
  audio.currentTime = 0;
  const attempt = audio.play();
  if(attempt && typeof attempt.catch === 'function'){
    return attempt.then(() => true).catch(() => {
      if(fallback) fallback();
      return false;
    });
  }
  return Promise.resolve(true);
}

function unlockAudio(options = {}){
  audioUnlocked = true;
  if(audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  updateBackgroundMusic();
}

function tryAutoplaySplashAudio(){
  if(!soundOn || !backgroundMusicOn || currentScreen !== 'splash') return;
  playSplashMusicNow();
  [120, 250, 800, 1600, 2600].forEach(delay => {
    setTimeout(() => {
      if(currentScreen === 'splash' && backgroundMusicOn) playSplashMusicNow();
    }, delay);
  });
}

function playSplashMusicNow(){
  if(!soundOn || !backgroundMusicOn || currentScreen !== 'splash') return Promise.resolve(false);
  const audio = audioLibrary.bgmSplash;
  if(!audio) return Promise.resolve(false);
  if(!audio.paused){
    currentMusicKey = 'bgmSplash';
    return Promise.resolve(true);
  }
  audio.muted = false;
  audio.currentTime = audio.currentTime || 0;
  currentMusicKey = 'bgmSplash';
  const attempt = audio.play();
  if(attempt && typeof attempt.then === 'function'){
    return attempt.then(() => true).catch(() => false);
  }
  return Promise.resolve(true);
}

function wireSplashAutoplayAttempts(){
  const splashMusic = audioLibrary.bgmSplash;
  if(splashMusic){
    ['loadeddata','canplay','canplaythrough'].forEach(eventName => {
      splashMusic.addEventListener(eventName, () => playSplashMusicNow(), {once:true});
    });
  }
  window.addEventListener('load', tryAutoplaySplashAudio, {once:true});
  document.addEventListener('readystatechange', tryAutoplaySplashAudio);
  document.addEventListener('visibilitychange', () => {
    if(!document.hidden) tryAutoplaySplashAudio();
  });
}

wireSplashAutoplayAttempts();

function clearDelayedAudioTimers(){
  delayedAudioTimers.forEach(timer => clearTimeout(timer));
  delayedAudioTimers = [];
}

function stopAudioAsset(key){
  const audio = audioLibrary[key];
  if(!audio) return;
  audio.pause();
  audio.currentTime = 0;
}

function stopLongAudio(){
  ['badgeUnlock','achievementStar','certificateReady','finalCelebration','scoreCount','missionHome','welcomeScientist'].forEach(stopAudioAsset);
}

function stopAllSoundEffects(){
  Object.keys(audioLibrary)
    .filter(key => !key.startsWith('bgm'))
    .forEach(stopAudioAsset);
}

function playAudioAssetLater(key, delay = 0, fallback){
  const timer = setTimeout(() => {
    delayedAudioTimers = delayedAudioTimers.filter(item => item !== timer);
    playAudioAsset(key, fallback);
  }, delay);
  delayedAudioTimers.push(timer);
}

function playClickSound(){
  playAudioAsset('click', () => {
    playTone(680, .07, 'triangle', .035);
    playTone(920, .08, 'sine', .025, .035);
  });
}
function playCorrectSound(){
  playAudioAsset('success', () => {
    playTone(660, .08, 'triangle', .04);
    playTone(880, .11, 'triangle', .045, .08);
  });
}
function playWrongSound(){
  playAudioAsset('error', () => {
    playTone(220, .12, 'sawtooth', .025);
    playTone(170, .14, 'sawtooth', .022, .1);
  });
}
function playCompleteSound(){
  playAudioAsset('completeMission', () => {
    playTone(523, .09, 'triangle', .04);
    playTone(659, .09, 'triangle', .04, .08);
    playTone(784, .16, 'triangle', .05, .16);
  });
}
function playPageTransitionSound(){
  playAudioAsset('pageTransition', () => playTone(660, .08, 'triangle', .025));
}
function playModalOpenSound(){
  playAudioAsset('modalOpen', () => playTone(760, .1, 'sine', .025));
}
function playModalCloseSound(){
  playAudioAsset('modalClose', () => playTone(520, .1, 'sine', .025));
}
function playDropCorrectSound(){
  playAudioAsset('dropCorrect', () => playCorrectSound());
}
function playDropWrongSound(){
  playAudioAsset('dropWrong', () => playWrongSound());
}
function playQuestionShowSound(){
  playAudioAsset('questionShow', () => playTone(620, .08, 'triangle', .025));
}
function playAnswerSelectSound(){
  playAudioAsset('answerSelect', () => playTone(520, .06, 'triangle', .025));
}
function playQuizCorrectSound(){
  playAudioAsset('quizCorrect', () => playCorrectSound());
}
function playQuizWrongSound(){
  playAudioAsset('quizWrong', () => playWrongSound());
}
function playBadgeUnlockSound(){
  playAudioAsset('badgeUnlock', () => playCompleteSound());
}
function playCertificateReadySound(){
  playAudioAsset('certificateReady', () => playCompleteSound());
}
function playWelcomeScientistSound(){
  stopAudioAsset('missionHome');
  const timer = setTimeout(() => {
    delayedAudioTimers = delayedAudioTimers.filter(item => item !== timer);
    if(currentScreen === 'home') playAudioAsset('welcomeScientist');
  }, 180);
  delayedAudioTimers.push(timer);
}
function playMissionHomeSound(){
  stopAudioAsset('welcomeScientist');
  const timer = setTimeout(() => {
    delayedAudioTimers = delayedAudioTimers.filter(item => item !== timer);
    if(currentScreen === 'home') playAudioAsset('missionHome');
  }, 160);
  delayedAudioTimers.push(timer);
}
function playFlipCardSound(){
  playAudioAsset('flipCard', () => playTone(720, .08, 'triangle', .025));
}
function playDingSound(){
  playAudioAsset('ding', () => playTone(880, .1, 'triangle', .03));
}
function playAchievementStarSound(delay = 0){
  playAudioAssetLater('achievementStar', delay, () => playTone(1047, .12, 'triangle', .035));
}
function playMissionActionSound(itemId){
  const actionSounds = {
    solution: 'chemicalPop',
    rod: 'stirLiquid',
    microscope: 'recordResult'
  };
  const key = actionSounds[itemId];
  if(key) playAudioAssetLater(key, 180);
}

function stopBackgroundMusic(){
  Object.keys(audioLibrary)
    .filter(key => key.startsWith('bgm'))
    .forEach(key => {
      const audio = audioLibrary[key];
      if(!audio) return;
      audio.pause();
      audio.currentTime = 0;
    });
  currentMusicKey = null;
}

function updateBackgroundMusic(){
  if(!backgroundMusicOn){
    stopBackgroundMusic();
    return;
  }

  const nextMusicKey = musicByScreen[currentScreen] || null;
  if(!nextMusicKey){
    stopBackgroundMusic();
    return;
  }
  const next = audioLibrary[nextMusicKey];
  if(!next) return;

  if(currentMusicKey === nextMusicKey && !next.paused) return;

  Object.keys(audioLibrary)
    .filter(key => key.startsWith('bgm') && key !== nextMusicKey)
    .forEach(key => {
      const audio = audioLibrary[key];
      if(!audio) return;
      audio.pause();
      audio.currentTime = 0;
    });

  currentMusicKey = nextMusicKey;
  const attempt = next.play();
  if(attempt && typeof attempt.catch === 'function') attempt.catch(() => {});
}

function updateSoundButtons(){
  document.querySelectorAll('.js-sound-toggle').forEach(el => {
    el.textContent = soundOn ? String.fromCodePoint(0x1F50A) : String.fromCodePoint(0x1F507);
    el.setAttribute('aria-label', soundOn ? 'Sound on' : 'Sound off');
  });
  updateSettingsToggles();
}

document.querySelectorAll('.js-sound-toggle').forEach(el => {
  el.addEventListener('click', () => {
    unlockAudio();
    soundOn = !soundOn;
    if(!soundOn) stopAllSoundEffects();
    updateSoundButtons();
    showToast(soundOn ? 'Sound on' : 'Sound off');
  });
});

function handleFirstAudioGesture(e){
  const isStartButton = e.target?.closest?.('#btnStartMission');
  unlockAudio({deferSplashReadySound: Boolean(isStartButton)});
}

['pointerdown','click','keydown','touchstart'].forEach(eventName => {
  document.documentElement.addEventListener(eventName, handleFirstAudioGesture, {once:true, passive:true, capture:true});
});

/* ------------------------------------------------------------
   5. SPLASH SCREEN — simulated asset loading
------------------------------------------------------------ */
function runSplash(){
  const fill = document.getElementById('splashProgress');
  const pct = document.getElementById('splashPct');
  const startBtn = document.getElementById('btnStartMission');
  const audioHint = document.getElementById('splashAudioHint');
  let progress = 0;

  const interval = setInterval(() => {
    progress += Math.random() * 12 + 6;
    if(progress >= 100){
      progress = 100;
      clearInterval(interval);
      startBtn.disabled = false;
      if(audioHint) audioHint.textContent = 'Ready. Click to start sound.';
    }
    fill.style.width = progress + '%';
    pct.textContent = Math.floor(progress) + '%';
  }, 220);

  // Animated loading dots
  const dotsEl = document.getElementById('loadingDots');
  let dotCount = 0;
  setInterval(() => {
    dotCount = (dotCount + 1) % 4;
    dotsEl.textContent = '.'.repeat(dotCount);
  }, 450);
}
document.getElementById('btnStartMission').addEventListener('click', () => {
  lastNavigationClickAt = Date.now();
  unlockAudio({deferSplashReadySound:true});
  playClickSound();
  goto('home');
});

/* ------------------------------------------------------------
   6. HOME / MISSION CONTROL
------------------------------------------------------------ */
function computeProgressPercent(){
  const flags = [state.briefingDone, state.procedureDone, state.missionDone, state.challengeDone];
  const done = flags.filter(Boolean).length;
  return Math.round((done / flags.length) * 100);
}
function refreshHomeProgress(){
  const p = computeProgressPercent();
  document.getElementById('homeProgressPct').textContent = p + '%';
  document.getElementById('homeProgressFill').style.width = p + '%';

  const achCard = document.getElementById('cardAchievement');
  if(state.challengeDone){
    achCard.classList.remove('locked');
  }else{
    achCard.classList.add('locked');
  }
}

function resetProgress(){
  localStorage.removeItem(STORAGE_KEY);
  state = loadState();
  refreshHomeProgress();
  renderMissionMap();
  showToast('Progress has been reset');
}

document.getElementById('btnResetProgress').addEventListener('click', () => {
  showDialog({
    icon: '↺',
    title: 'Reset Progress?',
    text: 'This will clear all your mission progress and scores.',
    buttonLabel: 'Yes, Reset',
    onClose: resetProgress
  });
});

/* ------------------------------------------------------------
   6A. MENU + SETTINGS MODALS
------------------------------------------------------------ */
const missionMapItems = [
  {key:'home', icon:'🏠', title:'Home', done:() => true, locked:() => false},
  {key:'briefing', icon:'📖', title:'Mission Briefing', done:() => state.briefingDone, locked:() => false},
  {key:'procedure', icon:'📋', title:'Mission Procedure', done:() => state.procedureDone, locked:() => false},
  {key:'mission', icon:'🧪', title:'Science Mission', done:() => state.missionDone, locked:() => false},
  {key:'challenge', icon:'🎯', title:'Mission Challenge', done:() => state.challengeDone, locked:() => false},
  {key:'achievement', icon:'🏆', title:'Achievement', done:() => state.challengeDone, locked:() => !state.challengeDone},
  {key:'certificate', icon:'📜', title:'Certificate', done:() => Boolean(state.studentName && state.studentName.trim()), locked:() => !state.challengeDone},
  {key:'developer', icon:'👩‍💻', title:'Developer', done:() => false, locked:() => false}
];

function getActiveScreenName(){
  const active = document.querySelector('.screen.active');
  if(!active) return currentScreen;
  const found = Object.entries(SCREEN_MAP).find(([, id]) => id === active.id);
  return found ? found[0] : currentScreen;
}

function renderMissionMap(){
  const list = document.getElementById('missionMapList');
  if(!list) return;

  const activeName = getActiveScreenName();
  list.innerHTML = '';

  missionMapItems.forEach((item, index) => {
    const isActive = item.key === activeName;
    const isLocked = item.locked();
    const isDone = item.done();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `map-item${isActive ? ' active' : ''}`;
    button.dataset.goto = item.key;
    button.disabled = isLocked;
    button.innerHTML = `
      <span class="map-icon">${item.icon}</span>
      <span class="map-title">${item.title}</span>
      <span class="map-status ${isActive ? 'current' : isLocked ? 'locked' : isDone ? 'done' : ''}">
        ${isActive ? '▶ Current Page' : isLocked ? '🔒' : isDone ? '✅' : ''}
      </span>
    `;
    list.appendChild(button);

    if(index < missionMapItems.length - 1){
      const arrow = document.createElement('div');
      arrow.className = 'map-arrow';
      arrow.textContent = '↓';
      list.appendChild(arrow);
    }
  });

  const progress = computeProgressPercent();
  document.getElementById('missionMapProgressPct').textContent = progress + '%';
  document.getElementById('missionMapProgressFill').style.width = progress + '%';
}

function openModal(id){
  if(id === 'missionMapModal') renderMissionMap();
  if(id === 'settingsModal'){
    hideSettingsResetConfirm();
    updateSettingsToggles();
  }
  const modal = document.getElementById(id);
  if(modal){
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    playModalOpenSound();
  }
}

function closeModal(id){
  const modal = document.getElementById(id);
  if(modal && modal.classList.contains('active')){
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    playModalCloseSound();
  }
}

function closeAllModals(){
  document.querySelectorAll('.veal-modal-overlay.active').forEach(modal => {
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
  });
  hideSettingsResetConfirm();
}

function updateSettingsToggles(){
  const soundToggle = document.getElementById('toggleSoundSetting');
  const musicToggle = document.getElementById('toggleMusicSetting');
  const soundLabel = document.getElementById('soundSettingLabel');
  const musicLabel = document.getElementById('musicSettingLabel');

  if(soundToggle){
    soundToggle.classList.toggle('is-on', soundOn);
    soundToggle.setAttribute('aria-pressed', String(soundOn));
  }
  if(musicToggle){
    musicToggle.classList.toggle('is-on', backgroundMusicOn);
    musicToggle.setAttribute('aria-pressed', String(backgroundMusicOn));
  }
  if(soundLabel) soundLabel.textContent = soundOn ? 'ON' : 'OFF';
  if(musicLabel) musicLabel.textContent = backgroundMusicOn ? 'ON' : 'OFF';
}

function hideSettingsResetConfirm(){
  const confirm = document.getElementById('settingsResetConfirm');
  if(confirm){
    confirm.classList.remove('active');
    confirm.setAttribute('aria-hidden', 'true');
  }
}

document.getElementById('btnMenu').addEventListener('click', () => {
  openModal('missionMapModal');
});

document.getElementById('btnSettings').addEventListener('click', () => {
  openModal('settingsModal');
});

document.querySelectorAll('[data-close-modal]').forEach(btn => {
  btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
});

document.querySelectorAll('.veal-modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', (e) => {
    if(e.target === overlay) closeModal(overlay.id);
  });
});

document.addEventListener('keydown', (e) => {
  if(e.key === 'Escape') closeAllModals();
});

document.getElementById('toggleSoundSetting').addEventListener('click', () => {
  unlockAudio();
  soundOn = !soundOn;
  if(!soundOn) stopAllSoundEffects();
  updateSoundButtons();
  showToast(soundOn ? 'Sound on' : 'Sound off');
});

document.getElementById('toggleMusicSetting').addEventListener('click', () => {
  unlockAudio();
  backgroundMusicOn = !backgroundMusicOn;
  updateSettingsToggles();
  updateBackgroundMusic();
  showToast(backgroundMusicOn ? 'Background music on' : 'Background music off');
});

document.getElementById('settingsResetBtn').addEventListener('click', () => {
  const confirm = document.getElementById('settingsResetConfirm');
  confirm.classList.add('active');
  confirm.setAttribute('aria-hidden', 'false');
});

document.getElementById('settingsResetCancel').addEventListener('click', hideSettingsResetConfirm);
document.getElementById('settingsResetConfirmBtn').addEventListener('click', () => {
  resetProgress();
  hideSettingsResetConfirm();
  closeModal('settingsModal');
});

/* ------------------------------------------------------------
   7. MISSION BRIEFING (THEORY)
------------------------------------------------------------ */
const vocabList = [
  {emoji:'🥽', word:'Goggles', def:'Eyewear that protects your eyes.', example:'"Put on your goggles first."'},
  {emoji:'🧤', word:'Gloves', def:'Worn to protect your hands.', example:'"Wear gloves before touching the solution."'},
  {emoji:'🧪', word:'Beaker', def:'A container for mixing liquids.', example:'"Pour the liquid into the beaker."'},
  {emoji:'💧', word:'Solution', def:'A liquid mixture of substances.', example:'"Add the blue solution slowly."'},
  {emoji:'🥄', word:'Stir', def:'To mix using a circular motion.', example:'"Stir the mixture for 10 seconds."'},
  {emoji:'🔍', word:'Observe', def:'To watch something carefully.', example:'"Observe the colour change closely."'},
  {emoji:'📋', word:'Record', def:'To write down what happens.', example:'"Record your result in the table."'},
  {emoji:'⚠️', word:'Caution', def:'A warning to be careful.', example:'"Caution: the solution may be hot."'}
];

const miniQuiz = {
  question: 'Which word below is an action verb?',
  options: ['Beaker', 'Carefully', 'Pour', 'Blue'],
  correctIndex: 2
};

let briefingTabIndex = 0;
const briefingTabCount = 5;

function renderBriefing(){
  renderVocabGrid();
  renderMiniQuiz();
  initExampleProcedureToggle();
  initStructureAccordion();
  initLanguageFeatureFlipCards();
  setBriefingTab(briefingTabIndex);
}

function renderVocabGrid(){
  const grid = document.getElementById('vocabGrid');
  if(grid.dataset.rendered) return;
  grid.innerHTML = vocabList.map(v => `
    <div class="vocab-card">
      <div class="vocab-emoji">${v.emoji}</div>
      <div class="vocab-word">${v.word}</div>
      <div class="vocab-def">${v.def}</div>
      <div class="vocab-example">${v.example}</div>
    </div>
  `).join('');
  grid.dataset.rendered = 'true';

  // Tap a vocabulary card to flip between its definition and an example sentence
  grid.querySelectorAll('.vocab-card').forEach(card => {
    card.addEventListener('click', () => {
      card.classList.toggle('revealed');
      playDingSound();
    });
  });
}

/* Definition tab — expandable "Example Procedure Text" card */
function initExampleProcedureToggle(){
  const btn = document.getElementById('btnSeeExample');
  if(!btn || btn.dataset.wired) return;
  btn.dataset.wired = 'true';
  const body = document.getElementById('exampleProcedureBody');
  btn.addEventListener('click', () => {
    const isOpen = body.classList.toggle('open');
    btn.textContent = isOpen ? 'Hide Example ▴' : 'Show Example ▾';
    playDingSound();
  });
}

/* Structure tab — accordion for Goal / Materials / Steps */
function initStructureAccordion(){
  const wrap = document.getElementById('structureAccordion');
  if(!wrap || wrap.dataset.wired) return;
  wrap.dataset.wired = 'true';
  wrap.querySelectorAll('.accordion-item').forEach(item => {
    item.addEventListener('click', () => {
      const idx = item.dataset.acc;
      const panel = wrap.querySelector(`.accordion-panel[data-accpanel="${idx}"]`);
      const willOpen = !item.classList.contains('open');
      // close all first (one open at a time keeps the layout tidy)
      wrap.querySelectorAll('.accordion-item').forEach(i => i.classList.remove('open'));
      wrap.querySelectorAll('.accordion-panel').forEach(p => p.classList.remove('open'));
      if(willOpen){
        item.classList.add('open');
        panel.classList.add('open');
      }
      playDingSound();
    });
  });
}

/* Language Features tab — tap-to-flip cards */
function initLanguageFeatureFlipCards(){
  const grid = document.getElementById('langFeatureGrid');
  if(!grid || grid.dataset.wired) return;
  grid.dataset.wired = 'true';
  grid.querySelectorAll('.flip-card').forEach(card => {
    card.addEventListener('click', () => {
      card.classList.toggle('flipped');
      playFlipCardSound();
    });
  });
}

function renderMiniQuiz(){
  const wrap = document.getElementById('miniQuizOptions');
  if(wrap.dataset.rendered) return;
  document.getElementById('miniQuizQ').textContent = miniQuiz.question;
  wrap.innerHTML = miniQuiz.options.map((opt, i) =>
    `<button class="option-btn" data-index="${i}">${opt}</button>`
  ).join('');
  wrap.dataset.rendered = 'true';

  wrap.querySelectorAll('.option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.index);
      const feedback = document.getElementById('miniQuizFeedback');
      wrap.querySelectorAll('.option-btn').forEach(b => b.classList.remove('correct','wrong'));
      if(idx === miniQuiz.correctIndex){
        btn.classList.add('correct');
        feedback.textContent = '✅ Correct! "Pour" is an action verb.';
        feedback.style.color = '#1c6e4a';
        playQuizCorrectSound();
      }else{
        btn.classList.add('wrong');
        wrap.children[miniQuiz.correctIndex].classList.add('correct');
        feedback.textContent = '❌ Not quite — the correct answer is "Pour".';
        feedback.style.color = '#8a2038';
        playQuizWrongSound();
      }
    });
  });
}

function setBriefingTab(index){
  briefingTabIndex = Math.max(0, Math.min(briefingTabCount - 1, index));
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.tab) === briefingTabIndex);
  });
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('active', Number(panel.dataset.panel) === briefingTabIndex);
  });
  document.getElementById('briefingIndicator').textContent = `${briefingTabIndex + 1} / ${briefingTabCount}`;

  // Mark briefing complete once the student reaches the mini quiz tab
  if(briefingTabIndex === briefingTabCount - 1 && !state.briefingDone){
    state.briefingDone = true;
    saveState();
  }
}

document.getElementById('briefingTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab-btn');
  if(btn){
    playClickSound();
    setBriefingTab(Number(btn.dataset.tab));
  }
});
document.getElementById('btnBriefingBack').addEventListener('click', () => {
  playClickSound();
  setBriefingTab(briefingTabIndex - 1);
});
document.getElementById('btnBriefingNext').addEventListener('click', () => {
  playClickSound();
  if(briefingTabIndex === briefingTabCount - 1){
    goto('procedure');
  }else{
    setBriefingTab(briefingTabIndex + 1);
  }
});

/* ------------------------------------------------------------
   8. MISSION PROCEDURE (TIMELINE)
------------------------------------------------------------ */
const procedureSteps = [
  {emoji:'🥽', text:'Wear safety goggles.'},
  {emoji:'🧤', text:'Put on your gloves.'},
  {emoji:'🧪', text:'Prepare the beaker.'},
  {emoji:'💧', text:'Pour the blue solution.'},
  {emoji:'🥄', text:'Stir carefully.'},
  {emoji:'🔍', text:'Observe the reaction.'},
  {emoji:'📋', text:'Record the result.'}
];
const stepColors = ['#7c5cf0','#5aa8f5','#3fc99a','#ffb14a','#ff8fa3','#c9769c','#5f3fd1'];

function renderProcedureTimeline(){
  const wrap = document.getElementById('procedureTimeline');
  if(wrap.dataset.rendered) return;
  wrap.innerHTML = procedureSteps.map((s, i) => `
    <div class="timeline-item">
      <div class="timeline-num" style="background:${stepColors[i % stepColors.length]}">${i + 1}</div>
      <div class="timeline-card"><span class="timeline-emoji">${s.emoji}</span> ${s.text}</div>
    </div>
  `).join('');
  wrap.dataset.rendered = 'true';
  state.procedureDone = true;
  saveState();
  playAudioAsset('stepReveal', () => playTone(700, .1, 'triangle', .025));
}

/* ------------------------------------------------------------
   9. SCIENCE MISSION — "LABORATORY PREPARATION GAME"
   A paper-doll dress-up game. Students read one English
   instruction at a time and drag (or tap) the matching piece of
   equipment onto the laboratory assistant or the workbench.
   Left zone = assistant + workbench. Right zone = equipment tray.
------------------------------------------------------------ */

/* Each mission: which equipment id is correct, where it is applied
   ('doll' = the assistant illustration, 'table' = the workbench),
   and the instruction text shown one at a time. */
const missionSteps = [
  { id:'goggles',    zone:'doll',  label:'Safety Gear', task:'Wear safety goggles before entering the laboratory.', hint:'Choose the item that protects your eyes.', learn:'Safety goggles protect your eyes from splashes.' },
  { id:'gloves',     zone:'doll',  label:'Safety Gear', task:'Put on your laboratory gloves.', hint:'Find the item that protects both hands.', learn:'Gloves keep your hands safe while handling materials.' },
  { id:'coat',       zone:'doll',  label:'Safety Gear', task:'Wear a laboratory coat.', hint:'Pick the white protective clothing.', learn:'A lab coat helps protect your clothes and skin.' },
  { id:'beaker',     zone:'table', label:'Setup', task:'Prepare a clean beaker on the table.', hint:'Look for the glass container.', learn:'A clean beaker keeps the experiment accurate.' },
  { id:'solution',   zone:'table', label:'Experiment', task:'Pour the blue solution into the beaker.', hint:'Choose the blue liquid sample.', learn:'Solutions are poured carefully to control the amount.' },
  { id:'rod',        zone:'table', label:'Experiment', task:'Stir the solution carefully with the glass rod.', hint:'Choose the long thin stirring tool.', learn:'A glass rod mixes the solution evenly.' },
  { id:'microscope', zone:'table', label:'Observation', task:'Observe the reaction using the microscope.', hint:'Pick the instrument used to see tiny details.', learn:'A microscope helps scientists observe small changes.' }
];

/* Equipment tray — icons only, no text labels. */
const missionItems = [
  { id:'goggles',    render:'emoji', emoji:'🥽' },
  { id:'gloves',     render:'emoji', emoji:'🧤' },
  { id:'coat',       render:'emoji', emoji:'🥼' },
  { id:'beaker',     render:'emoji', emoji:'🧪' },
  { id:'solution',   render:'solution' },
  { id:'rod',        render:'rod' },
  { id:'microscope', render:'emoji', emoji:'🔬' }
];

const sparkleEmojis = ['✨','⭐','💫'];

let missionStepIndex = 0;
let missionLocked = false; // prevents double-advancing while a feedback animation plays
let missionXP = 0;

function startMission(){
  missionStepIndex = 0;
  missionLocked = false;
  missionXP = 0;
  resetAssistantVisuals();
  renderMissionItems();
  renderMissionStep();
  updateXpBadge();
}

/* Shuffle equipment icons into a fresh random order in the tray grid */
function shuffledMissionItems(){
  const arr = missionItems.slice();
  for(let i = arr.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function renderMissionItems(){
  const grid = document.getElementById('equipmentGrid');
  const order = shuffledMissionItems();

  grid.innerHTML = order.map(it => {
    const label = missionItemLabels[it.id] || 'Laboratory equipment';
    return `
      <div class="equip-item" data-id="${it.id}" draggable="true" tabindex="0" role="button"
           aria-label="${label}">
        <span class="equip-orb" aria-hidden="true">
          <img class="mission-equipment-img" src="assets/images/mission/equipment/${it.id}.png" alt="">
        </span>
      </div>`;
  }).join('');

  grid.querySelectorAll('.equip-item').forEach(el => {
    el.addEventListener('click', () => {
      playAudioAsset('dragPick', () => playTone(720, .06, 'sine', .02));
      handleMissionItemAttempt(el);
    });
    el.addEventListener('keydown', (e) => {
      if(e.key === 'Enter' || e.key === ' '){
        e.preventDefault();
        playAudioAsset('dragPick', () => playTone(720, .06, 'sine', .02));
        handleMissionItemAttempt(el);
      }
    });
    el.addEventListener('dragstart', (e) => {
      if(missionLocked || el.classList.contains('used')){ e.preventDefault(); return; }
      el.classList.add('dragging');
      playAudioAsset('dragPick', () => playTone(720, .06, 'sine', .02));
      e.dataTransfer.setData('text/plain', el.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      playAudioAsset('dragDrop', () => playTone(320, .06, 'triangle', .018));
    });
  });

  wireMissionDropTargets();
}

const missionItemLabels = {
  goggles: 'Safety goggles',
  gloves: 'Laboratory gloves',
  coat: 'Laboratory coat',
  beaker: 'Clean beaker',
  solution: 'Blue solution',
  rod: 'Glass rod',
  microscope: 'Microscope'
};

function wireMissionDropTargets(){
  ['prepLeft'].forEach(zoneId => {
    const zone = document.getElementById(zoneId);
    if(zone.dataset.wired) return;
    zone.dataset.wired = 'true';

    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drag-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      const id = e.dataTransfer.getData('text/plain');
      const el = document.querySelector(`#equipmentGrid .equip-item[data-id="${id}"]`);
      playAudioAsset('dragDrop', () => playTone(320, .06, 'triangle', .018));
      if(el) handleMissionItemAttempt(el);
    });
  });
}

function renderMissionStep(){
  const total = missionSteps.length;
  const step = missionSteps[missionStepIndex];
  const taskEl = document.getElementById('missionTaskText');

  document.getElementById('missionStepLabel').textContent = `Mission ${missionStepIndex + 1} of ${total}`;
  const milestoneLabel = document.getElementById('missionMilestoneLabel');
  if(milestoneLabel) milestoneLabel.textContent = step.label;
  taskEl.textContent = step.task;
  taskEl.classList.remove('task-swap');

  const pct = Math.round((missionStepIndex / total) * 100);
  document.getElementById('missionProgressFill').style.width = pct + '%';

  const prepLeft = document.getElementById('prepLeft');
  prepLeft.classList.remove('drag-over','zone-wrong');
  prepLeft.classList.toggle('drop-target-active', true);

  document.getElementById('tableHint').textContent =
    step.zone === 'table' ? 'Bring the equipment to the workbench' : 'Prepare your workbench here';

  document.querySelectorAll('#equipmentGrid .equip-item').forEach(el => {
    el.classList.remove('correct-flash','wrong-flash','used','hint-glow');
  });

  const hintText = document.querySelector('.mission-hint-text');
  if(hintText){
    hintText.classList.remove('hint-active');
    hintText.textContent = step.zone === 'table'
      ? 'Drag or tap the correct tool, then bring it to the workbench.'
      : 'Drag or tap the correct safety item for the assistant.';
  }

  clearFeedback();
  setAssistantMood('neutral');
  missionLocked = false;
}

function handleMissionItemAttempt(el){
  if(missionLocked || el.classList.contains('used')) return;
  const step = missionSteps[missionStepIndex];
  const id = el.dataset.id;

  if(id === step.id){
    missionLocked = true;
    el.classList.add('correct-flash', 'used');
    playDropCorrectSound();
    applyEquipmentToAssistant(id);
    playMissionActionSound(id);
    setAssistantMood('happy');

    missionXP += 10;
    updateXpBadge();
    showMissionFeedback('✨ Excellent! +10 XP', 'ok');

    const zone = document.getElementById('prepLeft');
    spawnSparkles(zone, 8);

    setTimeout(() => {
      missionStepIndex++;

      if(missionStepIndex >= missionSteps.length){
        document.getElementById('missionProgressFill').style.width = '100%';
        state.missionDone = true;
        saveState();
        playAudioAsset('finalCelebration', () => playCompleteSound());
        missionXP += 100;
        updateXpBadge();
        setAssistantMood('celebrate');
        spawnSparkles(zone, 16);
        showDialog({
          icon: '★★★★★',
          title: 'Mission Complete!',
          text: 'Excellent Scientist! You have successfully prepared the laboratory and completed the experiment. Reward: +100 XP',
          buttonLabel: 'Continue to Mission Challenge',
          onClose: () => goto('challenge')
        });
      }else{
        const taskEl = document.getElementById('missionTaskText');
        taskEl.classList.add('task-swap');
        setTimeout(() => renderMissionStep(), 220);
      }
    }, 950);
  }else{
    missionLocked = true;
    el.classList.add('wrong-flash');
    document.getElementById('prepLeft').classList.add('zone-wrong');
    playDropWrongSound();
    setAssistantMood('confused');
    showMissionFeedback('❌ Not quite. Read the instruction carefully. Try again.', 'bad');
    setTimeout(() => {
      el.classList.remove('wrong-flash');
      document.getElementById('prepLeft').classList.remove('zone-wrong');
      setAssistantMood('neutral');
      missionLocked = false;
    }, 500);
  }
}

/* Attach the correct step id to the assistant / workbench visuals */
function applyEquipmentToAssistant(id){
  const svg = document.getElementById('assistantSvg');
  const beaker = document.getElementById('tableBeaker');

  if(id === 'goggles') svg.querySelector('#overlayGoggles').classList.add('worn');
  if(id === 'gloves') svg.querySelector('#overlayGloves').classList.add('worn');
  if(id === 'coat') svg.querySelector('#overlayCoat').classList.add('worn');

  if(id === 'beaker'){
    beaker.classList.add('placed');
  }
  if(id === 'solution'){
    beaker.classList.add('filled');
    spawnSparkles(document.getElementById('prepTable'), 5);
  }
  if(id === 'rod'){
    beaker.classList.add('stirred','stirring');
    setTimeout(() => beaker.classList.remove('stirring'), 2500);
  }
  if(id === 'microscope'){
    beaker.classList.add('reacting');
    spawnSparkles(document.getElementById('prepTable'), 10);
    setTimeout(() => beaker.classList.remove('reacting'), 1300);
  }
}

function resetAssistantVisuals(){
  document.querySelectorAll('#assistantSvg .equip-overlay').forEach(el => el.classList.remove('worn'));
  const beaker = document.getElementById('tableBeaker');
  beaker.classList.remove('placed','filled','stirred','stirring','reacting');
  setAssistantMood('neutral');
  document.getElementById('confusedBubble').classList.remove('show');
}

/* Bonus: subtle, lightweight mood animations — smile / confused / celebrate.
   Blinking runs continuously via CSS and is independent of mood. */
function setAssistantMood(mood){
  const svg = document.getElementById('assistantSvg');
  svg.classList.remove('mood-happy','mood-confused','mood-celebrate');
  const bubble = document.getElementById('confusedBubble');
  bubble.classList.remove('show');

  if(mood === 'happy'){
    svg.classList.add('mood-happy');
    setTimeout(() => svg.classList.remove('mood-happy'), 1200);
  }else if(mood === 'confused'){
    svg.classList.add('mood-confused');
    bubble.classList.add('show');
    setTimeout(() => {
      svg.classList.remove('mood-confused');
      bubble.classList.remove('show');
    }, 1300);
  }else if(mood === 'celebrate'){
    svg.classList.add('mood-celebrate');
  }
}

function updateXpBadge(){
  document.getElementById('missionXpBadge').textContent = `⭐ ${missionXP} XP`;
}

function showMissionFeedback(msg, kind){
  const el = document.getElementById('missionFeedback');
  const currentStep = missionSteps[missionStepIndex];
  if(currentStep && kind === 'ok'){
    msg = `Excellent. ${currentStep.learn} +10 XP`;
  }
  if(currentStep && kind === 'bad'){
    msg = `Not quite. ${currentStep.hint} Try again.`;
  }
  el.textContent = msg;
  el.classList.remove('ok','bad');
  el.classList.add(kind, 'show');
  clearTimeout(showMissionFeedback._t);
  showMissionFeedback._t = setTimeout(() => el.classList.remove('show'), 1400);
}
function clearFeedback(){
  const el = document.getElementById('missionFeedback');
  el.classList.remove('show','ok','bad');
}

/* Sparkle particle burst — small emoji particles fly outward from a zone's center */
function spawnSparkles(zone, count = 8){
  const rect = zone.getBoundingClientRect();
  for(let i = 0; i < count; i++){
    const span = document.createElement('span');
    span.className = 'sparkle-particle';
    span.textContent = sparkleEmojis[Math.floor(Math.random() * sparkleEmojis.length)];
    const angle = Math.random() * Math.PI * 2;
    const distance = 50 + Math.random() * 60;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    span.style.setProperty('--spark-end', `translate(${x}px, ${y}px)`);
    span.style.position = 'absolute';
    span.style.left = (rect.width / 2) + 'px';
    span.style.top = (rect.height / 2) + 'px';
    if(getComputedStyle(zone).position === 'static') zone.style.position = 'relative';
    zone.appendChild(span);
    setTimeout(() => span.remove(), 850);
  }
}

document.getElementById('btnMissionReset').addEventListener('click', () => {
  missionStepIndex = 0;
  missionLocked = false;
  missionXP = 0;
  resetAssistantVisuals();
  renderMissionItems();
  renderMissionStep();
  updateXpBadge();
  showToast('Laboratory reset — back to Mission 1');
});

document.getElementById('btnMissionHint').addEventListener('click', () => {
  const step = missionSteps[missionStepIndex];
  showToast('Hint: look closely at each icon in the tray!');

  const hintText = document.querySelector('.mission-hint-text');
  if(hintText){
    hintText.textContent = `Hint: ${step.hint}`;
    hintText.classList.add('hint-active');
    setTimeout(() => {
      hintText.classList.remove('hint-active');
      hintText.textContent = step.zone === 'table'
        ? 'Drag or tap the correct tool, then bring it to the workbench.'
        : 'Drag or tap the correct safety item for the assistant.';
    }, 2000);
  }

  const el = document.querySelector(`#equipmentGrid .equip-item[data-id="${step.id}"]`);
  if(el){
    el.classList.add('hint-glow');
    setTimeout(() => el.classList.remove('hint-glow'), 2000);
  }
});

/* ------------------------------------------------------------
   10. MISSION CHALLENGE — "FINAL SCIENTIST ASSESSMENT"
   A gamified 3-phase flow: Introduction -> 8 varied questions
   (with live progress bar, score, XP, and instant feedback) ->
   Summary screen, which then hands off to Achievement.
------------------------------------------------------------ */
const challengeQuestions = [
  {
    type: 'mcq',
    label: 'Multiple Choice',
    q: 'What should you wear before doing the experiment?',
    options: ['A hat', 'Safety goggles', 'Sunglasses', 'A scarf'],
    answer: 1,
    xp: 10
  },
  {
    type: 'truefalse',
    label: 'True / False',
    q: 'A procedure text tells us how to do something step by step.',
    answer: true,
    xp: 10
  },
  {
    type: 'sequence',
    label: 'Sequencing',
    q: 'Arrange the laboratory steps in the correct order.',
    items: ['Put on safety goggles', 'Prepare the beaker', 'Pour the solution', 'Stir carefully'],
    correctOrder: [0,1,2,3],
    xp: 10
  },
  {
    type: 'matching',
    label: 'Matching',
    q: 'Match each item with its correct use.',
    pairs: [
      {left:'Goggles', right:'Protect your eyes'},
      {left:'Gloves', right:'Protect your hands'},
      {left:'Beaker', right:'Hold the liquid'}
    ],
    xp: 10
  },
  {
    type: 'fillblank',
    label: 'Fill in the Blank',
    q: 'Complete the sentence: "____ the mixture carefully with a glass rod."',
    answer: 'stir',
    xp: 10
  },
  {
    type: 'image',
    label: 'Image Selection',
    q: 'Which picture shows the correct safety equipment?',
    options: [
      {emoji:'🥽', label:'Goggles'},
      {emoji:'🎩', label:'Top hat'},
      {emoji:'👑', label:'Crown'},
      {emoji:'🕶️', label:'Sunglasses'}
    ],
    answer: 0,
    xp: 10
  },
  {
    type: 'scenario',
    label: 'Scenario',
    scenario: 'You are about to start the experiment, but you notice you forgot to put on your gloves.',
    q: 'What should you do?',
    options: [
      'Continue without gloves, it will be fine',
      'Put on the gloves before touching any equipment',
      'Ask a friend to hold the beaker for you',
      'Ignore it since the solution is only water'
    ],
    answer: 1,
    xp: 15
  },
  {
    type: 'case',
    label: 'Final Case',
    scenario: 'A classmate pours the blue solution into the beaker first, then puts on their goggles and laboratory coat afterward.',
    q: 'What went wrong, and what is the correct order of safety steps?',
    options: [
      'Nothing is wrong — the order does not matter',
      'Goggles and coat should be worn before handling any solution',
      'The solution should have been poured before preparing the beaker',
      'Gloves are not necessary for this experiment'
    ],
    answer: 1,
    xp: 20
  }
];

let challengeIndex = 0;
let challengeAnswers = new Array(challengeQuestions.length).fill(null); // null | 'correct' | 'wrong'
let challengeScore = 0;
let challengeXP = 0;

const CHALLENGE_PHASES = {
  intro: 'challengeIntroPhase',
  quiz: 'challengeQuizPhase',
  summary: 'challengeSummaryPhase'
};

function setChallengePhase(phase){
  Object.values(CHALLENGE_PHASES).forEach(id => {
    document.getElementById(id).classList.remove('active');
  });
  document.getElementById(CHALLENGE_PHASES[phase]).classList.add('active');
}

/* Entering the Challenge screen always opens on the introduction card */
function startChallenge(){
  challengeIndex = 0;
  challengeAnswers = new Array(challengeQuestions.length).fill(null);
  challengeScore = 0;
  challengeXP = 0;
  setChallengePhase('intro');
}

document.getElementById('btnStartChallenge').addEventListener('click', () => {
  challengeIndex = 0;
  challengeAnswers = new Array(challengeQuestions.length).fill(null);
  challengeScore = 0;
  challengeXP = 0;
  updateQuizScoreLabel();
  updateQuizXpBadge();
  renderQuizNav();
  renderQuizQuestion();
  setChallengePhase('quiz');
});

function renderQuizNav(){
  const nav = document.getElementById('quizNav');
  nav.innerHTML = challengeQuestions.map((_, i) => {
    let cls = 'quiz-nav-dot';
    if(i === challengeIndex) cls += ' current';
    if(challengeAnswers[i] === 'correct') cls += ' answered-correct';
    if(challengeAnswers[i] === 'wrong') cls += ' answered-wrong';
    return `<div class="${cls}" data-index="${i}">${i + 1}</div>`;
  }).join('');
  nav.querySelectorAll('.quiz-nav-dot').forEach(dot => {
    dot.addEventListener('click', () => {
      challengeIndex = Number(dot.dataset.index);
      renderQuizQuestion();
      renderQuizNav();
    });
  });
}

function updateQuizScoreLabel(){
  document.getElementById('quizScoreLabel').textContent = `Score: ${challengeScore}`;
}
function updateQuizXpBadge(){
  document.getElementById('quizXpBadge').textContent = `⭐ ${challengeXP} XP`;
}
function updateQuizProgress(){
  const total = challengeQuestions.length;
  document.getElementById('quizCounterLabel').textContent = `Question ${challengeIndex + 1} of ${total}`;
  const answeredCount = challengeAnswers.filter(a => a !== null).length;
  const pct = Math.round((answeredCount / total) * 100);
  document.getElementById('quizProgressFill').style.width = pct + '%';
}

function markAnswered(index, correct){
  const wasAlreadyScored = challengeAnswers[index] !== null;
  challengeAnswers[index] = correct ? 'correct' : 'wrong';
  if(!wasAlreadyScored && correct){
    challengeScore += Math.round(100 / challengeQuestions.length);
    challengeXP += challengeQuestions[index].xp || 10;
  }
  updateQuizScoreLabel();
  updateQuizXpBadge();
  updateQuizProgress();
  renderQuizNav();
}

function renderQuizQuestion(){
  playQuestionShowSound();
  const q = challengeQuestions[challengeIndex];
  const badge = document.getElementById('quizTypeBadge');
  badge.textContent = q.label;
  badge.className = 'task-pill step-badge type-' + q.type;

  const area = document.getElementById('quizAnswerArea');
  const feedback = document.getElementById('quizFeedback');
  feedback.textContent = '';
  area.innerHTML = '';

  let questionHtml = '';
  if(q.type === 'scenario' || q.type === 'case'){
    const boxClass = q.type === 'scenario' ? 'scenario-box' : 'case-box';
    const boxIcon = q.type === 'scenario' ? '🧭' : '🧩';
    questionHtml += `<div class="${boxClass}">${boxIcon} ${q.scenario}</div>`;
  }
  document.getElementById('quizQuestion').innerHTML = questionHtml + `${challengeIndex + 1}. ${q.q}`;

  updateQuizProgress();

  const alreadyAnswered = challengeAnswers[challengeIndex] !== null;

  if(q.type === 'mcq' || q.type === 'scenario' || q.type === 'case'){
    q.options.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.className = 'option-btn';
      btn.textContent = `${String.fromCharCode(65+i)}. ${opt}`;
      if(alreadyAnswered){
        if(i === q.answer) btn.classList.add('correct');
        else if(challengeAnswers[challengeIndex] === 'wrong') btn.classList.add('wrong');
      }
      btn.addEventListener('click', () => {
        if(challengeAnswers[challengeIndex] !== null) return;
        playAnswerSelectSound();
        const correct = i === q.answer;
        btn.classList.add(correct ? 'correct' : 'wrong');
        if(!correct) area.children[q.answer].classList.add('correct');
        feedback.textContent = correct ? `✅ Correct! +${q.xp} XP` : '❌ Not quite right.';
        feedback.style.color = correct ? '#1c6e4a' : '#8a2038';
        correct ? playQuizCorrectSound() : playQuizWrongSound();
        markAnswered(challengeIndex, correct);
      });
      area.appendChild(btn);
    });
  }

  else if(q.type === 'image'){
    const grid = document.createElement('div');
    grid.className = 'image-select-grid';
    q.options.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.className = 'image-select-btn';
      btn.innerHTML = `<span class="image-select-emoji">${opt.emoji}</span><span>${opt.label}</span>`;
      if(alreadyAnswered){
        if(i === q.answer) btn.classList.add('correct');
        else if(challengeAnswers[challengeIndex] === 'wrong') btn.classList.add('wrong');
      }
      btn.addEventListener('click', () => {
        if(challengeAnswers[challengeIndex] !== null) return;
        playAnswerSelectSound();
        const correct = i === q.answer;
        btn.classList.add(correct ? 'correct' : 'wrong');
        if(!correct) grid.children[q.answer].classList.add('correct');
        feedback.textContent = correct ? `✅ Correct! +${q.xp} XP` : '❌ Not quite right.';
        feedback.style.color = correct ? '#1c6e4a' : '#8a2038';
        correct ? playQuizCorrectSound() : playQuizWrongSound();
        markAnswered(challengeIndex, correct);
      });
      grid.appendChild(btn);
    });
    area.appendChild(grid);
  }

  else if(q.type === 'truefalse'){
    ['True','False'].forEach((label) => {
      const btn = document.createElement('button');
      btn.className = 'option-btn';
      btn.textContent = label;
      const isTrueBtn = label === 'True';
      if(alreadyAnswered && isTrueBtn === q.answer) btn.classList.add('correct');
      btn.addEventListener('click', () => {
        if(challengeAnswers[challengeIndex] !== null) return;
        playAnswerSelectSound();
        const correct = isTrueBtn === q.answer;
        btn.classList.add(correct ? 'correct' : 'wrong');
        feedback.textContent = correct ? `✅ Correct! +${q.xp} XP` : `❌ The correct answer is ${q.answer ? 'True' : 'False'}.`;
        feedback.style.color = correct ? '#1c6e4a' : '#8a2038';
        correct ? playQuizCorrectSound() : playQuizWrongSound();
        markAnswered(challengeIndex, correct);
      });
      area.appendChild(btn);
    });
  }

  else if(q.type === 'fillblank'){
    const input = document.createElement('input');
    input.className = 'fill-blank-input';
    input.placeholder = 'Type your answer...';
    input.disabled = alreadyAnswered;
    const submit = document.createElement('button');
    submit.className = 'btn btn-primary btn-small';
    submit.style.marginTop = '10px';
    submit.textContent = 'Check Answer';
    submit.disabled = alreadyAnswered;
    submit.addEventListener('click', () => {
      if(challengeAnswers[challengeIndex] !== null) return;
      playAnswerSelectSound();
      const correct = input.value.trim().toLowerCase() === q.answer.toLowerCase();
      feedback.textContent = correct ? `✅ Correct! +${q.xp} XP` : `❌ The correct answer is "${q.answer}".`;
      feedback.style.color = correct ? '#1c6e4a' : '#8a2038';
      correct ? playQuizCorrectSound() : playQuizWrongSound();
      input.disabled = true; submit.disabled = true;
      markAnswered(challengeIndex, correct);
    });
    area.appendChild(input);
    area.appendChild(submit);
  }

  else if(q.type === 'matching'){
    const rightShuffled = q.pairs.map(p => p.right).sort(() => Math.random() - 0.5);
    q.pairs.forEach((pair) => {
      const row = document.createElement('div');
      row.className = 'match-row';
      const leftPill = document.createElement('div');
      leftPill.className = 'match-pill';
      leftPill.textContent = pair.left;
      const select = document.createElement('select');
      select.className = 'fill-blank-input';
      select.disabled = alreadyAnswered;
      select.innerHTML = `<option value="">Select match...</option>` +
        rightShuffled.map(r => `<option value="${r}">${r}</option>`).join('');
      row.appendChild(leftPill);
      row.appendChild(select);
      area.appendChild(row);
    });
    const submit = document.createElement('button');
    submit.className = 'btn btn-primary btn-small';
    submit.style.marginTop = '10px';
    submit.textContent = 'Check Matches';
    submit.disabled = alreadyAnswered;
    submit.addEventListener('click', () => {
      if(challengeAnswers[challengeIndex] !== null) return;
      playAnswerSelectSound();
      const selects = area.querySelectorAll('select');
      let allCorrect = true;
      selects.forEach((sel, i) => { if(sel.value !== q.pairs[i].right) allCorrect = false; });
      feedback.textContent = allCorrect ? `✅ All matched correctly! +${q.xp} XP` : '❌ Some matches are incorrect.';
      feedback.style.color = allCorrect ? '#1c6e4a' : '#8a2038';
      allCorrect ? playQuizCorrectSound() : playQuizWrongSound();
      selects.forEach(s => s.disabled = true);
      submit.disabled = true;
      markAnswered(challengeIndex, allCorrect);
    });
    area.appendChild(submit);
  }

  else if(q.type === 'sequence'){
    let order = q.items.map((_, i) => i);
    if(!alreadyAnswered) order = order.sort(() => Math.random() - 0.5);
    const list = document.createElement('div');
    list.className = 'arrange-list';
    renderArrangeList(list, order, q.items, alreadyAnswered);
    area.appendChild(list);

    const submit = document.createElement('button');
    submit.className = 'btn btn-primary btn-small';
    submit.style.marginTop = '10px';
    submit.textContent = 'Check Order';
    submit.disabled = alreadyAnswered;
    submit.addEventListener('click', () => {
      if(challengeAnswers[challengeIndex] !== null) return;
      playAnswerSelectSound();
      const currentOrder = Array.from(list.children).map(el => Number(el.dataset.value));
      const correct = JSON.stringify(currentOrder) === JSON.stringify(q.correctOrder);
      feedback.textContent = correct ? `✅ Perfect order! +${q.xp} XP` : '❌ That order is not quite right.';
      feedback.style.color = correct ? '#1c6e4a' : '#8a2038';
      correct ? playQuizCorrectSound() : playQuizWrongSound();
      submit.disabled = true;
      markAnswered(challengeIndex, correct);
    });
    area.appendChild(submit);
  }

  document.getElementById('btnQuizNext').textContent = challengeIndex === challengeQuestions.length - 1 ? 'Finish ✓' : 'Next ›';
}

function renderArrangeList(list, order, items, locked){
  list.innerHTML = '';
  order.forEach((itemIdx) => {
    const row = document.createElement('div');
    row.className = 'arrange-item';
    row.draggable = !locked;
    row.dataset.value = itemIdx;
    row.innerHTML = `<span class="drag-dots">⠿</span> ${items[itemIdx]}`;
    list.appendChild(row);
  });
  if(locked) return;

  let dragEl = null;
  list.addEventListener('dragstart', (e) => { dragEl = e.target.closest('.arrange-item'); });
  list.addEventListener('dragover', (e) => {
    e.preventDefault();
    const target = e.target.closest('.arrange-item');
    if(target && target !== dragEl){
      const rect = target.getBoundingClientRect();
      const after = (e.clientY - rect.top) > rect.height / 2;
      list.insertBefore(dragEl, after ? target.nextSibling : target);
    }
  });
}

document.getElementById('btnQuizBack').addEventListener('click', () => {
  if(challengeIndex > 0){ challengeIndex--; renderQuizQuestion(); renderQuizNav(); }
  else{ setChallengePhase('intro'); }
});
document.getElementById('btnQuizNext').addEventListener('click', () => {
  if(challengeIndex < challengeQuestions.length - 1){
    challengeIndex++;
    renderQuizQuestion();
    renderQuizNav();
  }else{
    finishChallenge();
  }
});

function finishChallenge(){
  const finalScore = Math.min(100, challengeScore);
  const correctCount = challengeAnswers.filter(a => a === 'correct').length;
  const total = challengeQuestions.length;

  state.challengeDone = true;
  state.challengeScore = finalScore;
  saveState();
  playAudioAsset('scoreCount', () => playCompleteSound());
  playAudioAssetLater('finalCelebration', 700, () => playCompleteSound());

  document.getElementById('summaryScore').textContent = finalScore;
  document.getElementById('summaryXp').textContent = challengeXP;
  document.getElementById('summaryCorrect').textContent = `${correctCount}/${total}`;

  const icon = document.getElementById('summaryIcon');
  const msg = document.getElementById('summaryMessage');
  if(finalScore >= 90){
    icon.textContent = '🏆';
    msg.textContent = 'Outstanding work, Young Scientist! You have mastered the laboratory mission.';
  }else if(finalScore >= 70){
    icon.textContent = '🎉';
    msg.textContent = 'Great job! You understand the laboratory procedure very well.';
  }else if(finalScore >= 40){
    icon.textContent = '👍';
    msg.textContent = 'Good effort! Review the Mission Briefing to sharpen your skills.';
  }else{
    icon.textContent = '💪';
    msg.textContent = 'Keep practicing! Revisit the Mission Briefing and try again.';
  }

  setChallengePhase('summary');
}

document.getElementById('btnViewAchievement').addEventListener('click', () => goto('achievement'));

/* ------------------------------------------------------------
   11. ACHIEVEMENT
------------------------------------------------------------ */
function renderAchievement(playEntrySound = true){
  const score = state.challengeScore || 0;
  document.getElementById('achievementScore').textContent = score;

  const starCount = score >= 90 ? 3 : score >= 70 ? 2 : score >= 40 ? 1 : 0;
  if(playEntrySound){
    if(starCount > 0) playAchievementStarSound(180);
    else playBadgeUnlockSound();
  }
  ['star1','star2','star3'].forEach((id, i) => {
    document.getElementById(id).style.opacity = i < starCount ? '1' : '0.25';
  });
}

document.getElementById('btnReplayMission').addEventListener('click', () => {
  goto('mission');
});

/* ------------------------------------------------------------
   12. CERTIFICATE
------------------------------------------------------------ */
function renderCertificate(playEntrySound = true){
  const nameInput = document.getElementById('studentNameInput');
  nameInput.value = state.studentName || '';
  updateCertificatePreview();
  if(playEntrySound) playCertificateReadySound();

  nameInput.oninput = () => {
    state.studentName = nameInput.value;
    saveState();
    updateCertificatePreview();
  };
}

function updateCertificatePreview(){
  document.getElementById('certName').textContent = state.studentName?.trim() || 'Young Scientist';
  document.getElementById('certScore').textContent = `${state.challengeScore || 0}/100`;
  document.getElementById('certDate').textContent = new Date().toLocaleDateString(undefined, {
    year:'numeric', month:'long', day:'numeric'
  });
}

document.getElementById('btnPrintCert').addEventListener('click', () => window.print());

/* ------------------------------------------------------------
   13. INIT
------------------------------------------------------------ */
document.addEventListener('DOMContentLoaded', () => {
  // Defensive: make sure exactly one screen (splash) is visible on load
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-splash').classList.add('active');
  currentScreen = 'splash';

  runSplash();
  updateSoundButtons();
  tryAutoplaySplashAudio();
  refreshHomeProgress();
});
