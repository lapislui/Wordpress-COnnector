const { useState, useEffect } = React;

function inputField(label, name, state, setState, type = "text", placeholder = "") {
  return React.createElement("label", { key: name, className: "field" }, [
    React.createElement("span", { key: "label" }, label),
    React.createElement("input", {
      key: "input",
      type,
      value: state[name],
      placeholder,
      onChange: (event) => setState({ ...state, [name]: event.target.value }),
      required: true
    })
  ]);
}

function statCard(title, value, detail) {
  return React.createElement("article", { className: "stat-card", key: title }, [
    React.createElement("span", { key: "title", className: "stat-label" }, title),
    React.createElement("strong", { key: "value", className: "stat-value" }, value),
    React.createElement("span", { key: "detail", className: "muted small" }, detail)
  ]);
}

function infoCard(label, value) {
  return React.createElement("article", { className: "info-card", key: label }, [
    React.createElement("span", { key: "label", className: "muted small" }, label),
    React.createElement("strong", { key: "value" }, value)
  ]);
}

function formatTime(value) {
  return new Date(value).toLocaleString();
}

function getInitials(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function buildSiteFromCreatePayload(payload) {
  return {
    ...payload.site,
    changeStats: {
      total: 0,
      pending: 0,
      approved: 0,
      declined: 0
    },
    recentChanges: [],
    clients: [
      {
        email: payload.client.email,
        displayName: payload.client.displayName
      }
    ]
  };
}

function App() {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState("Login with your developer account to manage client sites.");
  const [sites, setSites] = useState([]);
  const [activeSiteId, setActiveSiteId] = useState(null);
  const [view, setView] = useState("dashboard");
  const [loginForm, setLoginForm] = useState({
    email: "developer@example.com",
    password: "demo123"
  });
  const [siteForm, setSiteForm] = useState({
    siteUrl: "http://browser.site",
    siteName: "Browser Site",
    clientName: "Client Reviewer",
    clientEmail: "client@example.com",
    clientPassword: "demo12345"
  });

  async function fetchSites(token) {
    const response = await fetch("/developer/sites", {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    const payload = await response.json();

    if (!response.ok) {
      setStatus(payload.error || "Could not load sites.");
      return;
    }

    const nextSites = payload.sites || [];
    setSites(nextSites);
    setActiveSiteId((current) => current || nextSites[0]?.id || null);
  }

  async function handleLogin(event) {
    event.preventDefault();
    setStatus("Logging in...");

    const response = await fetch("/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(loginForm)
    });

    const payload = await response.json();
    if (!response.ok) {
      setStatus(payload.error || "Login failed.");
      return;
    }

    setSession(payload);
    setStatus(`Signed in as ${payload.user.displayName}`);
    await fetchSites(payload.token);
  }

  async function handleCreateSite(event) {
    event.preventDefault();

    if (!session) {
      setStatus("Login first.");
      return;
    }

    setStatus("Creating client workspace...");

    const response = await fetch("/developer/sites", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`
      },
      body: JSON.stringify(siteForm)
    });

    const payload = await response.json();
    if (!response.ok) {
      setStatus(payload.error || "Site registration failed.");
      return;
    }

    const nextSite = buildSiteFromCreatePayload(payload);
    setSites((current) => {
      const existingIndex = current.findIndex((site) => site.id === nextSite.id);

      if (existingIndex === -1) {
        return [nextSite, ...current];
      }

      const updated = [...current];
      updated[existingIndex] = {
        ...updated[existingIndex],
        ...nextSite
      };
      return updated;
    });

    setStatus(
      `Saved ${payload.site.siteName}. Browser login: ${payload.client.email}. WordPress API key ready.`
    );
    setActiveSiteId(payload.site.id);
    setView("sites");
    await fetchSites(session.token);
  }

  useEffect(() => {
    if (session?.token) {
      fetchSites(session.token);
    }
  }, [session]);

  const activeSite = sites.find((site) => site.id === activeSiteId) || null;
  const totalSites = sites.length;
  const totalClients = sites.reduce((sum, site) => sum + site.clients.length, 0);
  const totalPending = sites.reduce((sum, site) => sum + site.changeStats.pending, 0);
  const totalChanges = sites.reduce((sum, site) => sum + site.changeStats.total, 0);
  const recentActivity = [...sites]
    .flatMap((site) =>
      site.recentChanges.map((change) => ({
        ...change,
        siteName: site.siteName,
        siteUrl: site.siteUrl
      }))
    )
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .slice(0, 6);

  if (!session) {
    return React.createElement(
      "div",
      { className: "login-shell" },
      React.createElement("div", { className: "login-panel" }, [
        React.createElement("div", { key: "eyebrow", className: "login-eyebrow" }, "WebSync Control"),
        React.createElement("h1", { key: "title" }, "Manage all client sites in one dashboard"),
        React.createElement(
          "p",
          { key: "desc", className: "muted" },
          "Track WordPress reviews, browser-extension feedback, client accounts, and site credentials from one place."
        ),
        React.createElement(
          "form",
          { key: "form", className: "login-form", onSubmit: handleLogin },
          [
            inputField("Developer Email", "email", loginForm, setLoginForm, "email"),
            inputField("Developer Password", "password", loginForm, setLoginForm, "password"),
            React.createElement("button", { key: "submit", type: "submit", className: "primary-button" }, "Open Dashboard")
          ]
        ),
        React.createElement("p", { key: "status", className: "muted" }, status)
      ])
    );
  }

  return React.createElement("div", { className: "app-shell" }, [
    React.createElement("aside", { key: "sidebar", className: "sidebar" }, [
      React.createElement("div", { key: "brand", className: "brand" }, [
        React.createElement("div", { key: "logo", className: "brand-logo" }, "W"),
        React.createElement("div", { key: "name" }, [
          React.createElement("strong", { key: "strong" }, "WebSync"),
          React.createElement("span", { key: "span", className: "muted small" }, "Client review ops")
        ])
      ]),
      React.createElement("nav", { key: "nav", className: "sidebar-nav" }, [
        React.createElement(
          "button",
          {
            key: "dashboard",
            className: `nav-button ${view === "dashboard" ? "active" : ""}`,
            onClick: () => setView("dashboard")
          },
          "Dashboard"
        ),
        React.createElement(
          "button",
          {
            key: "sites",
            className: `nav-button ${view === "sites" ? "active" : ""}`,
            onClick: () => setView("sites")
          },
          "Client Sites"
        ),
        React.createElement(
          "button",
          {
            key: "create",
            className: `nav-button ${view === "create" ? "active" : ""}`,
            onClick: () => setView("create")
          },
          "Add Workspace"
        )
      ]),
      React.createElement("section", { key: "clients", className: "sidebar-list" }, [
        React.createElement("div", { key: "title", className: "sidebar-heading" }, "Active Clients"),
        ...sites.map((site) =>
          React.createElement(
            "button",
            {
              key: site.id,
              className: `site-pill ${site.id === activeSiteId ? "selected" : ""}`,
              onClick: () => {
                setActiveSiteId(site.id);
                setView("sites");
              }
            },
            [
              React.createElement("div", { key: "avatar", className: "site-pill-avatar" }, getInitials(site.siteName)),
              React.createElement("div", { key: "copy", className: "site-pill-copy" }, [
                React.createElement("strong", { key: "name" }, site.siteName),
                React.createElement(
                  "span",
                  { key: "meta", className: "muted small" },
                  `${site.changeStats.pending} pending`
                )
              ])
            ]
          )
        )
      ]),
      React.createElement("div", { key: "profile", className: "sidebar-profile" }, [
        React.createElement("div", { key: "avatar", className: "profile-avatar" }, getInitials(session.user.displayName)),
        React.createElement("div", { key: "meta" }, [
          React.createElement("strong", { key: "name" }, session.user.displayName),
          React.createElement("span", { key: "role", className: "muted small" }, "Agency Admin")
        ])
      ])
    ]),
    React.createElement("main", { key: "main", className: "main-panel" }, [
      React.createElement("section", { key: "hero", className: "hero-panel" }, [
        React.createElement("div", { key: "copy" }, [
          React.createElement("div", { key: "eyebrow", className: "panel-eyebrow" }, "Multi-client control center"),
          React.createElement("h1", { key: "title" }, "Manage feedback, credentials, and WordPress review activity"),
          React.createElement(
            "p",
            { key: "desc", className: "muted hero-copy" },
            "Track every client site, issue browser-plugin logins, and keep the WordPress plugin synced with one shared review server."
          )
        ]),
        React.createElement("div", { key: "status", className: "status-banner" }, status)
      ]),
      React.createElement("section", { key: "stats", className: "stat-grid" }, [
        statCard("Client Sites", totalSites, "Connected WordPress installs"),
        statCard("Active Logins", totalClients, "Browser extension client accounts"),
        statCard("Pending Reviews", totalPending, "Waiting for client approval"),
        statCard("Total Changes", totalChanges, "Tracked across all sites")
      ]),
      view === "dashboard" &&
        React.createElement("section", { key: "dashboard", className: "dashboard-grid" }, [
          React.createElement("div", { key: "overview", className: "glass-card" }, [
            React.createElement("div", { key: "heading", className: "section-title" }, "Recent Activity"),
            recentActivity.length === 0
              ? React.createElement("p", { key: "empty", className: "muted" }, "No change activity yet.")
              : recentActivity.map((item) =>
                  React.createElement("article", { key: item.id, className: "activity-row" }, [
                    React.createElement("div", { key: "badge", className: `status-dot ${item.status}` }),
                    React.createElement("div", { key: "copy", className: "activity-copy" }, [
                      React.createElement("strong", { key: "title" }, item.postTitle),
                      React.createElement(
                        "span",
                        { key: "site", className: "muted small" },
                        `${item.siteName} - ${item.assignedClientEmail}`
                      ),
                      React.createElement("p", { key: "summary", className: "muted" }, item.summary)
                    ]),
                    React.createElement("time", { key: "time", className: "muted small" }, formatTime(item.updatedAt))
                  ])
                )
          ]),
          React.createElement("div", { key: "workspace", className: "glass-card" }, [
            React.createElement("div", { key: "heading", className: "section-title" }, "Quick Create"),
            React.createElement(
              "form",
              { key: "form", className: "site-form", onSubmit: handleCreateSite },
              [
                React.createElement("div", { key: "grid", className: "form-grid" }, [
                  inputField("Site URL", "siteUrl", siteForm, setSiteForm, "url", "https://clientsite.com"),
                  inputField("Site Name", "siteName", siteForm, setSiteForm, "text", "Client Site"),
                  inputField("Client Name", "clientName", siteForm, setSiteForm, "text", "Sarah Johnson"),
                  inputField("Client Email", "clientEmail", siteForm, setSiteForm, "email", "client@site.com"),
                  inputField("Client Password", "clientPassword", siteForm, setSiteForm, "text", "secure-password")
                ]),
                React.createElement("button", { key: "submit", type: "submit", className: "primary-button" }, "Create Workspace")
              ]
            )
          ])
        ]),
      view === "sites" &&
        React.createElement("section", { key: "sites-view", className: "site-detail-layout" }, [
          React.createElement("div", { key: "list", className: "glass-card" }, [
            React.createElement("div", { key: "heading", className: "section-title" }, "All Client Sites"),
            ...sites.map((site) =>
              React.createElement(
                "button",
                {
                  key: site.id,
                  className: `site-row ${site.id === activeSiteId ? "selected" : ""}`,
                  onClick: () => setActiveSiteId(site.id)
                },
                [
                  React.createElement("div", { key: "copy", className: "site-row-copy" }, [
                    React.createElement("strong", { key: "name" }, site.siteName),
                    React.createElement("span", { key: "url", className: "muted small" }, site.siteUrl)
                  ]),
                  React.createElement("span", { key: "pending", className: "site-row-count" }, `${site.changeStats.pending} pending`)
                ]
              )
            )
          ]),
          React.createElement("div", { key: "detail", className: "glass-card" }, [
            activeSite
              ? React.createElement(React.Fragment, { key: "detail-fragment" }, [
                  React.createElement("div", { key: "header", className: "site-header" }, [
                    React.createElement("div", { key: "copy" }, [
                      React.createElement("div", { key: "eyebrow", className: "panel-eyebrow" }, "Client workspace"),
                      React.createElement("h2", { key: "name" }, activeSite.siteName),
                      React.createElement("p", { key: "url", className: "muted" }, activeSite.siteUrl)
                    ]),
                    React.createElement("a", { key: "link", href: activeSite.siteUrl, target: "_blank", rel: "noreferrer", className: "ghost-link" }, "Open site")
                  ]),
                  React.createElement("div", { key: "meta", className: "site-meta-grid" }, [
                    infoCard("WordPress API Key", activeSite.wordpressApiKey),
                    infoCard(
                      "Browser Plugin Clients",
                      activeSite.clients.map((client) => client.email).join(", ") || "No client logins yet"
                    ),
                    infoCard("Pending Reviews", String(activeSite.changeStats.pending)),
                    infoCard("Total Requests", String(activeSite.changeStats.total))
                  ]),
                  React.createElement("div", { key: "recent", className: "subsection" }, [
                    React.createElement("div", { key: "title", className: "section-title" }, "Latest Review Threads"),
                    activeSite.recentChanges.length === 0
                      ? React.createElement("p", { key: "empty", className: "muted" }, "No review threads for this site yet.")
                      : activeSite.recentChanges.map((change) =>
                          React.createElement("article", { key: change.id, className: "thread-card" }, [
                            React.createElement("div", { key: "top", className: "thread-top" }, [
                              React.createElement("strong", { key: "post" }, change.postTitle),
                              React.createElement("span", { key: "status", className: `status-chip ${change.status}` }, change.status)
                            ]),
                            React.createElement("p", { key: "summary", className: "muted" }, change.summary),
                            React.createElement("div", { key: "meta", className: "thread-meta" }, [
                              React.createElement("span", { key: "client" }, change.assignedClientEmail),
                              React.createElement("span", { key: "time" }, formatTime(change.updatedAt))
                            ])
                          ])
                        )
                  ])
                ])
              : React.createElement("p", { key: "empty", className: "muted" }, "Select a site to inspect its workspace.")
          ])
        ]),
      view === "create" &&
        React.createElement("section", { key: "create-view", className: "glass-card" }, [
          React.createElement("div", { key: "title", className: "section-title" }, "Create a New Client Workspace"),
          React.createElement(
            "form",
            { key: "form", className: "site-form", onSubmit: handleCreateSite },
            [
              React.createElement("div", { key: "grid", className: "form-grid" }, [
                inputField("Site URL", "siteUrl", siteForm, setSiteForm, "url", "https://clientsite.com"),
                inputField("Site Name", "siteName", siteForm, setSiteForm, "text", "Client Site"),
                inputField("Client Name", "clientName", siteForm, setSiteForm, "text", "Sarah Johnson"),
                inputField("Client Email", "clientEmail", siteForm, setSiteForm, "email", "client@site.com"),
                inputField("Client Password", "clientPassword", siteForm, setSiteForm, "text", "secure-password")
              ]),
              React.createElement("button", { key: "submit", type: "submit", className: "primary-button" }, "Create Site, Plugin Key, and Client Login")
            ]
          )
        ])
    ])
  ]);
}

ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App));
