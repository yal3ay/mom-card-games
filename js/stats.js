/**
 * 妈妈的荣誉积分、每日打卡、小目标与勋章激励体系（本地永久存档）
 */

const STATS_KEY = 'mom_cards_career_stats_v2';

export const TITLES = [
  { minScore: 0,    name: '开心新手妈妈' },
  { minScore: 200,  name: '纸牌小能手' },
  { minScore: 600,  name: '牌桌巧手达人' },
  { minScore: 1200, name: '金牌升级大师' },
  { minScore: 2500, name: '至尊牌王妈妈' }
];

export const MEDALS = [
  { id: 'first_win',   iconKey: 'star',    name: '初露锋芒',   desc: '赢下第 1 局牌',         check: (d) => d.totalWins >= 1 },
  { id: 'streak_2',    iconKey: 'flame',   name: '好运连连',   desc: '达成 2 连胜',           check: (d) => d.bestStreak >= 2 },
  { id: 'streak_3',    iconKey: 'crown',   name: '三连霸主',   desc: '达成 3 连胜',           check: (d) => d.bestStreak >= 3 },
  { id: 'flowers_10',  iconKey: 'flower',  name: '红花满园',   desc: '累计获得 10 朵小红花',  check: (d) => d.flowers >= 10 },
  { id: 'play_5',      iconKey: 'cards',   name: '牌桌常客',   desc: '累计赢下 5 局',         check: (d) => d.totalWins >= 5 },
  { id: 'level_5',     iconKey: 'shield',  name: '升级达人',   desc: '拖拉机升到打 5 或以上', check: (d) => d.maxTractorLevel >= 5 },
  { id: 'score_1000',  iconKey: 'trophy',  name: '千分牌神',   desc: '总积分突破 1000 分',    check: (d) => d.totalPoints >= 1000 },
  { id: 'champion_a',  iconKey: 'diamond', name: '大满贯王',   desc: '拖拉机打过 A 夺冠',     check: (d) => d.tractorChampionships >= 1 }
];

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

class CareerStats {
  constructor() {
    this.data = {
      totalPoints: 0,
      flowers: 0,
      totalWins: 0,
      totalLosses: 0,
      winStreak: 0,
      lossStreak: 0,
      bestStreak: 0,
      spiderWins: 0,
      tractorWins: 0,
      maxTractorLevel: 2,
      tractorChampionships: 0,
      unlockedMedals: [],
      checkInDays: 0,
      lastCheckIn: '',
      dailyDate: '',
      dailyPlayed: 0,
      dailyWins: 0,
      dailyProgress: 0, // 抓分或收牌进度
      dailyClaimed: { play1: false, win1: false, active: false }
    };
    this.load();
    this.ensureToday();
  }

  load() {
    try {
      let raw = localStorage.getItem(STATS_KEY) || localStorage.getItem('mom_cards_career_stats_v1');
      if (!raw && typeof window !== 'undefined' && window.AndroidStore?.get) {
        raw = window.AndroidStore.get(STATS_KEY);
        if (raw) localStorage.setItem(STATS_KEY, raw);
      }
      const saved = JSON.parse(raw || 'null');
      if (saved) {
        this.data = {
          ...this.data,
          ...saved,
          dailyClaimed: { ...this.data.dailyClaimed, ...(saved.dailyClaimed || {}) }
        };
      }
    } catch (_) {}
  }

  save() {
    try {
      const json = JSON.stringify(this.data);
      localStorage.setItem(STATS_KEY, json);
      if (typeof window !== 'undefined' && window.AndroidStore?.set) {
        window.AndroidStore.set(STATS_KEY, json);
      }
    } catch (_) {}
  }

  ensureToday() {
    const t = todayStr();
    if (this.data.dailyDate !== t) {
      this.data.dailyDate = t;
      this.data.dailyPlayed = 0;
      this.data.dailyWins = 0;
      this.data.dailyProgress = 0;
      this.data.dailyClaimed = { play1: false, win1: false, active: false };
      this.save();
    }
  }

  canCheckInToday() {
    return this.data.lastCheckIn !== todayStr();
  }

  doDailyCheckIn() {
    if (!this.canCheckInToday()) return null;
    this.data.lastCheckIn = todayStr();
    this.data.checkInDays++;
    const bonusPts = 50 + Math.min(50, (this.data.checkInDays - 1) * 10);
    const bonusFlowers = 2;
    this.data.totalPoints += bonusPts;
    this.data.flowers += bonusFlowers;
    const newMedals = this.checkNewMedals();
    this.save();
    return { bonusPts, bonusFlowers, checkInDays: this.data.checkInDays, newMedals };
  }

  getTitle() {
    let title = TITLES[0].name;
    for (const t of TITLES) {
      if (this.data.totalPoints >= t.minScore) title = t.name;
    }
    return title;
  }

  getNextTitleInfo() {
    for (const t of TITLES) {
      if (this.data.totalPoints < t.minScore) {
        return { nextName: t.name, need: t.minScore - this.data.totalPoints, target: t.minScore };
      }
    }
    return { nextName: null, need: 0, target: this.data.totalPoints };
  }

  getDailyQuests() {
    this.ensureToday();
    return [
      {
        key: 'play1',
        title: '今日开心开一局牌',
        current: Math.min(1, this.data.dailyPlayed),
        target: 1,
        pts: 30,
        flowers: 1,
        done: this.data.dailyClaimed.play1
      },
      {
        key: 'win1',
        title: '今日赢下 1 局牌',
        current: Math.min(1, this.data.dailyWins),
        target: 1,
        pts: 80,
        flowers: 2,
        done: this.data.dailyClaimed.win1
      },
      {
        key: 'active',
        title: '今日累计抓满 80 分',
        current: Math.min(80, this.data.dailyProgress),
        target: 80,
        pts: 60,
        flowers: 2,
        done: this.data.dailyClaimed.active
      }
    ];
  }

  checkDailyQuests() {
    this.ensureToday();
    const completed = [];
    if (!this.data.dailyClaimed.play1 && this.data.dailyPlayed >= 1) {
      this.data.dailyClaimed.play1 = true;
      this.data.totalPoints += 30;
      this.data.flowers += 1;
      completed.push('今日开心开一局（+30分 · +1小红花）');
    }
    if (!this.data.dailyClaimed.win1 && this.data.dailyWins >= 1) {
      this.data.dailyClaimed.win1 = true;
      this.data.totalPoints += 80;
      this.data.flowers += 2;
      completed.push('今日首胜（+80分 · +2小红花）');
    }
    if (!this.data.dailyClaimed.active && this.data.dailyProgress >= 80) {
      this.data.dailyClaimed.active = true;
      this.data.totalPoints += 60;
      this.data.flowers += 2;
      completed.push('今日牌技达标（+60分 · +2小红花）');
    }
    return completed;
  }

  checkNewMedals() {
    const newly = [];
    for (const m of MEDALS) {
      if (!this.data.unlockedMedals.includes(m.id) && m.check(this.data)) {
        this.data.unlockedMedals.push(m.id);
        this.data.flowers += 2;
        newly.push(m);
      }
    }
    return newly;
  }

  recordPlayStarted() {
    this.ensureToday();
    this.data.dailyPlayed++;
    const questRewards = this.checkDailyQuests();
    const newMedals = this.checkNewMedals();
    this.save();
    return { questRewards, newMedals };
  }

  recordActivityProgress(amount) {
    this.ensureToday();
    this.data.dailyProgress += amount;
    const questRewards = this.checkDailyQuests();
    const newMedals = this.checkNewMedals();
    this.save();
    return { questRewards, newMedals };
  }

  recordWin(game, bonusPoints = 100, isChampion = false, tractorLevelReached = 2) {
    this.ensureToday();
    this.data.totalWins++;
    this.data.dailyWins++;
    this.data.winStreak++;
    this.data.lossStreak = 0;
    if (this.data.winStreak > this.data.bestStreak) {
      this.data.bestStreak = this.data.winStreak;
    }
    if (tractorLevelReached > this.data.maxTractorLevel) {
      this.data.maxTractorLevel = tractorLevelReached;
    }

    const streakBonus = this.data.winStreak >= 2 ? Math.min(100, (this.data.winStreak - 1) * 25) : 0;
    const earned = bonusPoints + streakBonus;
    const flowersEarned = isChampion ? 5 : this.data.winStreak >= 2 ? 3 : 2;

    this.data.totalPoints += earned;
    this.data.flowers += flowersEarned;
    if (game === 'spider') this.data.spiderWins++;
    if (game === 'tractor') {
      this.data.tractorWins++;
      if (isChampion) this.data.tractorChampionships++;
    }

    const questRewards = this.checkDailyQuests();
    const newMedals = this.checkNewMedals();
    this.save();
    return {
      earned,
      flowersEarned,
      streakBonus,
      streak: this.data.winStreak,
      totalPoints: this.data.totalPoints,
      flowers: this.data.flowers,
      title: this.getTitle(),
      questRewards,
      newMedals
    };
  }

  recordLoss(encouragementPoints = 25) {
    this.ensureToday();
    this.data.totalLosses++;
    this.data.winStreak = 0;
    this.data.lossStreak = (this.data.lossStreak || 0) + 1;
    this.data.totalPoints += encouragementPoints;
    this.data.flowers += 1; // 参与也有 1 朵鼓励小红花
    const questRewards = this.checkDailyQuests();
    const newMedals = this.checkNewMedals();
    this.save();
    return {
      earned: encouragementPoints,
      flowersEarned: 1,
      totalPoints: this.data.totalPoints,
      flowers: this.data.flowers,
      title: this.getTitle(),
      questRewards,
      newMedals
    };
  }
}

export const careerStats = new CareerStats();
