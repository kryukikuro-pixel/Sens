const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const APPLICATIONS_FILE = path.join(__dirname, "data", "applications.json");
const BANNED_IPS_FILE = path.join(__dirname, "data", "bannedIps.json");
const SETTINGS_FILE = path.join(__dirname, "data", "settings.json");

const MAX_APPLICATIONS_PER_IP = 2;

const ALLOWED_IPS = [
  "220.89.72.182",
  "::1",
  "127.0.0.1"
];

const DEFAULT_SETTINGS = {
  brand: "레전드야생",
  navHome: "홈",
  navInfo: "서버정보",
  navApply: "가입신청",
  badge: "KOREAN MINECRAFT SERVER",
  heroTitle: "레전드야생 서버",
  homeDescription: "깔끔한 시스템과 안정적인 운영을 목표로 하는 한국 마인크래프트 서버입니다.",
  copyButtonText: "서버 주소 복사",
  applyButtonText: "가입 신청하기",
  serverAddressLabel: "서버 주소",
  serverStatusLabel: "서버 상태",
  serverAddress: "ls.lucystudio.kr:50270",
  infoTitle: "서버 특징",
  guideTitle: "접속 안내",
  features: [
    "깔끔한 디자인",
    "안정적인 운영",
    "한국 유저 중심",
    "가입 신청 시스템 지원"
  ],
  guides: [
    "버전: 1.21.x",
    "서버 주소 복사 후 멀티플레이에서 추가",
    "닉네임 신청 후 관리자가 확인"
  ],
  joinMiniTitle: "JOIN REQUEST",
  joinTitle: "가입 신청",
  applyDescription: "아래에 마인크래프트 닉네임을 입력하면 관리자가 확인할 수 있습니다.",
  playerNameLabel: "마인크래프트 닉네임",
  playerNamePlaceholder: "예: KR_Yuki",
  submitButtonText: "신청 보내기"
};

app.set("trust proxy", true);
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function ensureFile(filePath, defaultValue) {
  const dir = path.dirname(filePath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2), "utf8");
  }
}

function readJson(filePath, defaultValue) {
  ensureFile(filePath, defaultValue);

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    console.error(`JSON 읽기 실패: ${filePath}`, err);
    return defaultValue;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function normalizeIp(ip) {
  if (!ip) return "";
  if (ip.startsWith("::ffff:")) return ip.replace("::ffff:", "");
  return ip;
}

function isAdminIp(ip) {
  return ALLOWED_IPS.includes(normalizeIp(ip));
}

function generateId() {
  return Date.now() + "_" + Math.random().toString(36).slice(2, 10);
}

function getApplications() {
  return readJson(APPLICATIONS_FILE, []);
}

function saveApplications(data) {
  writeJson(APPLICATIONS_FILE, data);
}

function getBannedIps() {
  return readJson(BANNED_IPS_FILE, []);
}

function saveBannedIps(data) {
  writeJson(BANNED_IPS_FILE, data);
}

function getSettings() {
  const saved = readJson(SETTINGS_FILE, DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    features: Array.isArray(saved.features) ? saved.features : DEFAULT_SETTINGS.features,
    guides: Array.isArray(saved.guides) ? saved.guides : DEFAULT_SETTINGS.guides
  };
}

function saveSettings(data) {
  writeJson(SETTINGS_FILE, data);
}

app.get("/api/settings", (req, res) => {
  return res.json(getSettings());
});

app.post("/api/apply", (req, res) => {
  const { playerName } = req.body;
  const clientIp = normalizeIp(req.ip);

  const bannedIps = getBannedIps();
  if (bannedIps.includes(clientIp)) {
    return res.status(403).json({
      message: "차단된 IP이므로 가입 신청을 할 수 없습니다."
    });
  }

  if (!playerName || typeof playerName !== "string") {
    return res.status(400).json({ message: "닉네임이 올바르지 않습니다." });
  }

  const trimmedName = playerName.trim();

  if (trimmedName.length < 2 || trimmedName.length > 16) {
    return res.status(400).json({ message: "닉네임은 2자 이상 16자 이하만 가능합니다." });
  }

  if (!/^[a-zA-Z0-9_]+$/.test(trimmedName)) {
    return res.status(400).json({ message: "닉네임은 영문, 숫자, 밑줄(_)만 사용할 수 있습니다." });
  }

  const applications = getApplications();

  const sameIpPendingCount = applications.filter((item) =>
    item.ip === clientIp && item.status === "pending"
  ).length;

  if (sameIpPendingCount >= MAX_APPLICATIONS_PER_IP) {
    return res.status(429).json({
      message: "한 IP당 대기 중인 가입 신청은 최대 2개까지만 가능합니다."
    });
  }

  const alreadyPendingSameName = applications.some((item) =>
    item.playerName.toLowerCase() === trimmedName.toLowerCase() && item.status === "pending"
  );

  if (alreadyPendingSameName) {
    return res.status(409).json({
      message: "이미 대기 중인 같은 닉네임 신청이 있습니다."
    });
  }

  applications.push({
    id: generateId(),
    playerName: trimmedName,
    ip: clientIp,
    status: "pending",
    createdAt: new Date().toISOString()
  });

  saveApplications(applications);

  return res.json({
    message: `가입 신청이 정상적으로 접수되었습니다. (${sameIpPendingCount + 1}/${MAX_APPLICATIONS_PER_IP})`
  });
});

app.get("/api/applications", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  return res.json(getApplications());
});

app.get("/api/admin/banned-ips", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  return res.json(getBannedIps());
});

app.post("/api/admin/ban-ip", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const targetIp = normalizeIp(req.body.ip);

  if (!targetIp) {
    return res.status(400).json({ message: "차단할 IP가 올바르지 않습니다." });
  }

  const bannedIps = getBannedIps();

  if (!bannedIps.includes(targetIp)) {
    bannedIps.push(targetIp);
    saveBannedIps(bannedIps);
  }

  return res.json({ message: "IP가 차단되었습니다." });
});

app.post("/api/admin/unban-ip", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const targetIp = normalizeIp(req.body.ip);
  const bannedIps = getBannedIps().filter((item) => item !== targetIp);
  saveBannedIps(bannedIps);

  return res.json({ message: "IP 차단이 해제되었습니다." });
});

app.post("/api/admin/application-status", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const { id, status } = req.body;

  if (!id || !["accepted", "rejected"].includes(status)) {
    return res.status(400).json({ message: "요청 값이 올바르지 않습니다." });
  }

  const applications = getApplications();
  const target = applications.find((item) => item.id === id);

  if (!target) {
    return res.status(404).json({ message: "신청을 찾을 수 없습니다." });
  }

  target.status = status;
  target.processedAt = new Date().toISOString();
  saveApplications(applications);

  return res.json({
    message: status === "accepted" ? "신청을 수락했습니다." : "신청을 거절했습니다."
  });
});

app.post("/api/admin/settings", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const current = getSettings();
  const body = req.body || {};

  const next = {
    brand: String(body.brand ?? current.brand).trim(),
    navHome: String(body.navHome ?? current.navHome).trim(),
    navInfo: String(body.navInfo ?? current.navInfo).trim(),
    navApply: String(body.navApply ?? current.navApply).trim(),
    badge: String(body.badge ?? current.badge).trim(),
    heroTitle: String(body.heroTitle ?? current.heroTitle).trim(),
    homeDescription: String(body.homeDescription ?? current.homeDescription).trim(),
    copyButtonText: String(body.copyButtonText ?? current.copyButtonText).trim(),
    applyButtonText: String(body.applyButtonText ?? current.applyButtonText).trim(),
    serverAddressLabel: String(body.serverAddressLabel ?? current.serverAddressLabel).trim(),
    serverStatusLabel: String(body.serverStatusLabel ?? current.serverStatusLabel).trim(),
    serverAddress: String(body.serverAddress ?? current.serverAddress).trim(),
    infoTitle: String(body.infoTitle ?? current.infoTitle).trim(),
    guideTitle: String(body.guideTitle ?? current.guideTitle).trim(),
    features: String(body.featuresText ?? current.features.join("\n"))
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean),
    guides: String(body.guidesText ?? current.guides.join("\n"))
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean),
    joinMiniTitle: String(body.joinMiniTitle ?? current.joinMiniTitle).trim(),
    joinTitle: String(body.joinTitle ?? current.joinTitle).trim(),
    applyDescription: String(body.applyDescription ?? current.applyDescription).trim(),
    playerNameLabel: String(body.playerNameLabel ?? current.playerNameLabel).trim(),
    playerNamePlaceholder: String(body.playerNamePlaceholder ?? current.playerNamePlaceholder).trim(),
    submitButtonText: String(body.submitButtonText ?? current.submitButtonText).trim()
  };

  saveSettings(next);
  return res.json({ message: "사이트 문구가 저장되었습니다." });
});

app.get("/admin", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).send(`
      <!DOCTYPE html>
      <html lang="ko">
      <head>
        <meta charset="UTF-8" />
        <title>접근 불가</title>
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body class="admin-page">
        <div class="admin-wrap">
          <div class="admin-card">
            <h1>접근 불가</h1>
            <p>허용된 IP에서만 신청자 목록을 볼 수 있습니다.</p>
          </div>
        </div>
      </body>
      </html>
    `);
  }

  return res.send(`
    <!DOCTYPE html>
    <html lang="ko">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>관리자 페이지</title>
      <link rel="stylesheet" href="/style.css" />
    </head>
    <body class="admin-page">
      <div class="admin-wrap">
        <div class="admin-card">
          <h1>관리자 페이지</h1>
          <p class="muted">가입 신청 관리 / IP 차단 / 사이트 전체 문구 수정</p>
          <button onclick="loadAll()">새로고침</button>
        </div>

        <div class="admin-card">
          <h2>가입 신청 목록</h2>
          <div id="applications">불러오는 중...</div>
        </div>

        <div class="admin-card">
          <h2>차단된 IP</h2>
          <input id="banIpInput" placeholder="차단할 IP 입력" />
          <button onclick="banIp()">IP 차단</button>
          <div id="bannedIps" style="margin-top:16px;">불러오는 중...</div>
        </div>

        <div class="admin-card">
          <h2>사이트 전체 문구 수정</h2>

          <label>브랜드명</label>
          <input id="brand" />

          <label>상단 메뉴 - 홈</label>
          <input id="navHome" />

          <label>상단 메뉴 - 서버정보</label>
          <input id="navInfo" />

          <label>상단 메뉴 - 가입신청</label>
          <input id="navApply" />

          <label>배지 문구</label>
          <input id="badge" />

          <label>메인 제목</label>
          <input id="heroTitle" />

          <label>메인 설명</label>
          <textarea id="homeDescription"></textarea>

          <label>복사 버튼 문구</label>
          <input id="copyButtonText" />

          <label>가입 버튼 문구</label>
          <input id="applyButtonText" />

          <label>서버 주소 라벨</label>
          <input id="serverAddressLabel" />

          <label>서버 상태 라벨</label>
          <input id="serverStatusLabel" />

          <label>서버 주소</label>
          <input id="serverAddress" />

          <label>서버 특징 제목</label>
          <input id="infoTitle" />

          <label>서버 특징 목록 (한 줄에 하나)</label>
          <textarea id="featuresText"></textarea>

          <label>접속 안내 제목</label>
          <input id="guideTitle" />

          <label>접속 안내 목록 (한 줄에 하나)</label>
          <textarea id="guidesText"></textarea>

          <label>가입 섹션 소제목</label>
          <input id="joinMiniTitle" />

          <label>가입 섹션 제목</label>
          <input id="joinTitle" />

          <label>가입 설명</label>
          <textarea id="applyDescription"></textarea>

          <label>닉네임 입력 라벨</label>
          <input id="playerNameLabel" />

          <label>닉네임 입력 플레이스홀더</label>
          <input id="playerNamePlaceholder" />

          <label>제출 버튼 문구</label>
          <input id="submitButtonText" />

          <button onclick="saveSettings()">저장</button>
          <p id="settingsMessage" class="muted"></p>
        </div>
      </div>

      <script>
        async function loadApplications() {
          const wrap = document.getElementById("applications");

          try {
            const res = await fetch("/api/applications");
            const data = await res.json();

            if (!res.ok) {
              wrap.innerHTML = "<p>" + (data.message || "불러오기 실패") + "</p>";
              return;
            }

            if (!Array.isArray(data) || data.length === 0) {
              wrap.innerHTML = "<p>아직 신청자가 없습니다.</p>";
              return;
            }

            const rows = data.map((item, index) => {
              const statusClass = item.status === "accepted"
                ? "accepted"
                : item.status === "rejected"
                ? "rejected"
                : "pending";

              return \`
                <tr>
                  <td>\${index + 1}</td>
                  <td>\${item.playerName}</td>
                  <td>\${item.ip}</td>
                  <td class="\${statusClass}">\${item.status}</td>
                  <td>\${new Date(item.createdAt).toLocaleString("ko-KR")}</td>
                  <td>
                    <button onclick="updateStatus('\${item.id}', 'accepted')">수락</button>
                    <button onclick="updateStatus('\${item.id}', 'rejected')">거절</button>
                    <button onclick="banByIp('\${item.ip}')">IP 차단</button>
                  </td>
                </tr>
              \`;
            }).join("");

            wrap.innerHTML = \`
              <table>
                <thead>
                  <tr>
                    <th>번호</th>
                    <th>닉네임</th>
                    <th>IP</th>
                    <th>상태</th>
                    <th>신청 시간</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>\${rows}</tbody>
              </table>
            \`;
          } catch (err) {
            console.error(err);
            wrap.innerHTML = "<p>불러오기 실패</p>";
          }
        }

        async function updateStatus(id, status) {
          const res = await fetch("/api/admin/application-status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, status })
          });

          const data = await res.json();
          alert(data.message || "처리 완료");
          loadApplications();
        }

        async function banIp() {
          const ip = document.getElementById("banIpInput").value.trim();
          if (!ip) {
            alert("IP를 입력해주세요.");
            return;
          }

          const res = await fetch("/api/admin/ban-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip })
          });

          const data = await res.json();
          alert(data.message || "완료");
          document.getElementById("banIpInput").value = "";
          loadBannedIps();
        }

        async function banByIp(ip) {
          const res = await fetch("/api/admin/ban-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip })
          });

          const data = await res.json();
          alert(data.message || "완료");
          loadBannedIps();
        }

        async function unbanIp(ip) {
          const res = await fetch("/api/admin/unban-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip })
          });

          const data = await res.json();
          alert(data.message || "완료");
          loadBannedIps();
        }

        async function loadBannedIps() {
          const wrap = document.getElementById("bannedIps");

          try {
            const res = await fetch("/api/admin/banned-ips");
            const data = await res.json();

            if (!res.ok) {
              wrap.innerHTML = "<p>" + (data.message || "불러오기 실패") + "</p>";
              return;
            }

            if (!Array.isArray(data) || data.length === 0) {
              wrap.innerHTML = "<p>차단된 IP가 없습니다.</p>";
              return;
            }

            wrap.innerHTML = data.map((ip) => \`
              <div style="margin-bottom:8px;">
                <span>\${ip}</span>
                <button onclick="unbanIp('\${ip}')">차단 해제</button>
              </div>
            \`).join("");
          } catch (err) {
            console.error(err);
            wrap.innerHTML = "<p>불러오기 실패</p>";
          }
        }

        async function loadSettings() {
          const res = await fetch("/api/settings");
          const data = await res.json();

          document.getElementById("brand").value = data.brand || "";
          document.getElementById("navHome").value = data.navHome || "";
          document.getElementById("navInfo").value = data.navInfo || "";
          document.getElementById("navApply").value = data.navApply || "";
          document.getElementById("badge").value = data.badge || "";
          document.getElementById("heroTitle").value = data.heroTitle || "";
          document.getElementById("homeDescription").value = data.homeDescription || "";
          document.getElementById("copyButtonText").value = data.copyButtonText || "";
          document.getElementById("applyButtonText").value = data.applyButtonText || "";
          document.getElementById("serverAddressLabel").value = data.serverAddressLabel || "";
          document.getElementById("serverStatusLabel").value = data.serverStatusLabel || "";
          document.getElementById("serverAddress").value = data.serverAddress || "";
          document.getElementById("infoTitle").value = data.infoTitle || "";
          document.getElementById("guideTitle").value = data.guideTitle || "";
          document.getElementById("featuresText").value = (data.features || []).join("\\n");
          document.getElementById("guidesText").value = (data.guides || []).join("\\n");
          document.getElementById("joinMiniTitle").value = data.joinMiniTitle || "";
          document.getElementById("joinTitle").value = data.joinTitle || "";
          document.getElementById("applyDescription").value = data.applyDescription || "";
          document.getElementById("playerNameLabel").value = data.playerNameLabel || "";
          document.getElementById("playerNamePlaceholder").value = data.playerNamePlaceholder || "";
          document.getElementById("submitButtonText").value = data.submitButtonText || "";
        }

        async function saveSettings() {
          const payload = {
            brand: document.getElementById("brand").value,
            navHome: document.getElementById("navHome").value,
            navInfo: document.getElementById("navInfo").value,
            navApply: document.getElementById("navApply").value,
            badge: document.getElementById("badge").value,
            heroTitle: document.getElementById("heroTitle").value,
            homeDescription: document.getElementById("homeDescription").value,
            copyButtonText: document.getElementById("copyButtonText").value,
            applyButtonText: document.getElementById("applyButtonText").value,
            serverAddressLabel: document.getElementById("serverAddressLabel").value,
            serverStatusLabel: document.getElementById("serverStatusLabel").value,
            serverAddress: document.getElementById("serverAddress").value,
            infoTitle: document.getElementById("infoTitle").value,
            guideTitle: document.getElementById("guideTitle").value,
            featuresText: document.getElementById("featuresText").value,
            guidesText: document.getElementById("guidesText").value,
            joinMiniTitle: document.getElementById("joinMiniTitle").value,
            joinTitle: document.getElementById("joinTitle").value,
            applyDescription: document.getElementById("applyDescription").value,
            playerNameLabel: document.getElementById("playerNameLabel").value,
            playerNamePlaceholder: document.getElementById("playerNamePlaceholder").value,
            submitButtonText: document.getElementById("submitButtonText").value
          };

          const res = await fetch("/api/admin/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });

          const data = await res.json();
          document.getElementById("settingsMessage").textContent = data.message || "저장 완료";
        }

        function loadAll() {
          loadApplications();
          loadBannedIps();
          loadSettings();
        }

        loadAll();
      </script>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log("서버 실행 중: http://localhost:" + PORT);
});