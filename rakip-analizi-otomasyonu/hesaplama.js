// Make > "Code" modülü (JavaScript) için: 4. kutucuk, hesaplama ve filtre.
// Girdiler (Make'te modülün "Input" alanına eşle):
//   posts      : Apify instagram-scraper'ın döndürdüğü gönderi listesi (dizi ya da JSON metni)
//   followers  : Apify instagram-profile-scraper'dan followersCount
//   username   : rakibin kullanıcı adı
//   threshold  : tutan içerik eşiği, varsayılan 1.5 (ortalamanın katı)
//   maxPosts   : rapora girecek en fazla gönderi, varsayılan 5
//   minAgeHours: bu saatten yeni gönderiler hesaba katılmaz, varsayılan 48

function analyze({ posts, followers, username, threshold = 1.5, maxPosts = 5, minAgeHours = 48, now = Date.now() }) {
  const list = (typeof posts === "string" ? JSON.parse(posts) : posts) || [];
  const f = Number(followers) || 0;
  if (!f) return { username, error: "Takipçi sayısı gelmedi" };

  const rows = list
    .filter(p => p && p.shortCode && !p.isPinned)
    .filter(p => (now - new Date(p.timestamp).getTime()) / 36e5 >= minAgeHours)
    .map(p => {
      const tagged = (p.taggedUsers || []).map(u => u.username);
      const coauthors = (p.coauthorProducers || []).map(u => u.username);
      const mentions = p.mentions || [];
      const partners = [...new Set([...tagged, ...coauthors, ...mentions])].filter(u => u && u !== username);
      const likes = Math.max(Number(p.likesCount) || 0, 0); // gizli beğenide -1 gelir
      const comments = Number(p.commentsCount) || 0;
      const views = p.type === "Video" ? Number(p.videoPlayCount || p.videoViewCount) || null : null;
      return {
        shortCode: p.shortCode,
        url: p.url || `https://www.instagram.com/p/${p.shortCode}/`,
        type: p.type === "Video" ? "Reels" : p.type === "Sidecar" ? "Carousel" : "Fotoğraf",
        date: (p.timestamp || "").slice(0, 10),
        caption: (p.caption || "").slice(0, 300),
        likes, comments, views,
        partners,
        paidPartnership: !!p.paidPartnership,
        isCollab: partners.length > 0 || !!p.paidPartnership,
        engagementRate: (likes + comments) / f,
        viewRate: views != null ? views / f : null,
      };
    });

  const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const avgEng = avg(rows.map(r => r.engagementRate));
  const avgView = avg(rows.filter(r => r.viewRate != null).map(r => r.viewRate));

  for (const r of rows) {
    r.engagementVsAvg = avgEng ? r.engagementRate / avgEng : 0;
    r.viewVsAvg = r.viewRate != null && avgView ? r.viewRate / avgView : 0;
    r.score = Math.max(r.engagementVsAvg, r.viewVsAvg);
    r.isWinner = r.score >= threshold;
  }

  const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
  const slim = r => ({
    shortCode: r.shortCode, url: r.url, type: r.type, date: r.date, caption: r.caption,
    likes: r.likes, comments: r.comments, views: r.views, partners: r.partners,
    paidPartnership: r.paidPartnership,
    engagementRatePct: round(r.engagementRate * 100, 3),
    viewRatePct: r.viewRate != null ? round(r.viewRate * 100, 3) : null,
    score: round(r.score, 2),
  });
  const winners = rows.filter(r => r.isWinner).sort((a, b) => b.score - a.score);

  return {
    username,
    followers: f,
    postsAnalyzed: rows.length,
    avgEngagementRatePct: round(avgEng * 100, 3),
    avgViewRatePct: round(avgView * 100, 3),
    collabCount: rows.filter(r => r.isCollab).length,
    winnerCount: winners.length,
    topPosts: winners.slice(0, maxPosts).map(slim),
    topCollabs: winners.filter(r => r.isCollab).slice(0, maxPosts).map(slim),
  };
}

// Make Code modülünde son satır olarak bunu bırak:
// return analyze(input);
if (typeof module !== "undefined") module.exports = { analyze };
