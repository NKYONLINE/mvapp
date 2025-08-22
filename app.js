"use strict";

// IMDb Suggestion API (public, no key): https://v2.sg.media-imdb.com/suggestion/{first-letter}/{query}.json
// Example: https://v2.sg.media-imdb.com/suggestion/i/inception.json

(function() {
	const dom = {
		searchInput: document.getElementById("searchInput"),
		cancelSearchBtn: document.getElementById("cancelSearchBtn"),
		searchBtn: document.getElementById("searchBtn"),
		typeFilter: document.getElementById("typeFilter"),
		yearFrom: document.getElementById("yearFrom"),
		yearTo: document.getElementById("yearTo"),
		sortSelect: document.getElementById("sortSelect"),
		pageSizeSelect: document.getElementById("pageSizeSelect"),
		clearFiltersBtn: document.getElementById("clearFiltersBtn"),
		statusText: document.getElementById("statusText"),
		errorText: document.getElementById("errorText"),
		resultsGrid: document.getElementById("resultsGrid"),
		prevPageBtn: document.getElementById("prevPageBtn"),
		nextPageBtn: document.getElementById("nextPageBtn"),
		loadMoreBtn: document.getElementById("loadMoreBtn"),
		pageInfo: document.getElementById("pageInfo"),
	};

	const state = {
		query: "",
		results: [], // All results (filtered, before pagination)
		pageIndex: 0, // zero-based
		pageSize: 20,
		isLoading: false,
		appendMode: false,
		lastFetchedQuery: "",
		// filters
		filterType: "all",
		yearFrom: undefined,
		yearTo: undefined,
		sort: "relevance",
	};

	const IMDB_SUGGESTION_BASE = "https://v2.sg.media-imdb.com/suggestion";

	function debounce(fn, delay) {
		let timeout;
		return function(...args) {
			clearTimeout(timeout);
			timeout = setTimeout(() => fn.apply(this, args), delay);
		};
	}

	function setStatus(message) {
		dom.statusText.textContent = message || "";
	}

	function setError(message) {
		if (message) {
			dom.errorText.textContent = message;
			dom.errorText.hidden = false;
		} else {
			dom.errorText.textContent = "";
			dom.errorText.hidden = true;
		}
	}

	function updateButtons() {
		const totalPages = Math.ceil(state.results.length / state.pageSize) || 0;
		dom.prevPageBtn.disabled = state.pageIndex <= 0;
		dom.nextPageBtn.disabled = state.pageIndex >= Math.max(0, totalPages - 1);
		dom.loadMoreBtn.disabled = state.pageIndex >= Math.max(0, totalPages - 1);
		dom.pageInfo.textContent = totalPages > 0 ? `Page ${state.pageIndex + 1} of ${totalPages}` : "Page 0 of 0";
	}

	function extractImageUrl(iField) {
		if (!iField) return undefined;
		// v2 can return: { imageUrl, width, height } OR [url, width, height] OR string url
		if (typeof iField === "string") return iField;
		if (Array.isArray(iField)) return iField[0];
		if (typeof iField === "object") return iField.imageUrl || iField.url || undefined;
		return undefined;
	}

	function buildImageUrl(imageLike) {
		const raw = extractImageUrl(imageLike);
		if (!raw) return undefined;
		try {
			const url = new URL(raw);
			return url.href.replace(/_SX\d+_/i, "_SX400_");
		} catch {
			return raw;
		}
	}

	function normalizeType(q) {
		if (!q) return "";
		switch (String(q).toLowerCase()) {
			case "feature": return "feature";
			case "tv series": return "tvSeries";
			case "tv mini-series": return "tvMiniSeries";
			case "tv movie": return "tvMovie";
			case "tv episode": return "tvEpisode";
			case "tv special": return "tvSpecial";
			case "short": return "short";
			case "video": return "video";
			case "video game": return "videoGame";
			case "podcast series": return "podcastSeries";
			default:
				return String(q).replace(/\s+/g, "");
		}
	}

	function humanizeType(normalized) {
		switch (normalized) {
			case "feature": return "MOVIE";
			case "tvSeries": return "TV SERIES";
			case "tvMiniSeries": return "MINI SERIES";
			case "tvMovie": return "TV MOVIE";
			case "tvEpisode": return "EPISODE";
			case "tvSpecial": return "SPECIAL";
			case "short": return "SHORT";
			case "video": return "VIDEO";
			case "videoGame": return "GAME";
			case "podcastSeries": return "PODCAST";
			default: return (normalized || "").toUpperCase();
		}
	}

	function toCardData(item) {
		// IMDb suggestion item fields commonly present: id, l(label), q(kind), y(year), i(image), s(cast)
		const id = item?.id || item?.idIMDB || "";
		const normalizedType = normalizeType(item?.q);
		return {
			id,
			title: item?.l || item?.title || "Untitled",
			year: item?.y || undefined,
			type: normalizedType,
			imageUrl: buildImageUrl(item?.i),
			imdbUrl: id && id.startsWith("tt") ? `https://www.imdb.com/title/${id}/` : undefined,
			sub: item?.s || "",
			relevance: item?._rank || 0,
		};
	}

	function applyFiltersAndSorting(rawItems) {
		let items = rawItems
			.filter(x => (x?.id || "").startsWith("tt")) // keep titles, exclude names
			.map(toCardData);

		// filter by type
		if (state.filterType && state.filterType !== "all") {
			items = items.filter(x => (x.type || "") === state.filterType);
		}
		// filter by year
		if (state.yearFrom) {
			items = items.filter(x => typeof x.year === "number" ? x.year >= state.yearFrom : true);
		}
		if (state.yearTo) {
			items = items.filter(x => typeof x.year === "number" ? x.year <= state.yearTo : true);
		}

		// sorting
		switch (state.sort) {
			case "titleAsc":
				items.sort((a, b) => a.title.localeCompare(b.title));
				break;
			case "titleDesc":
				items.sort((a, b) => b.title.localeCompare(a.title));
				break;
			case "yearAsc":
				items.sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
				break;
			case "yearDesc":
				items.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
				break;
			default:
				// relevance - keep original order (API ranked)
				break;
		}

		return items;
	}

	function paginate(items) {
		const start = state.pageIndex * state.pageSize;
		const end = start + state.pageSize;
		return items.slice(start, end);
	}

	function renderSkeletons(count) {
		const fragment = document.createDocumentFragment();
		for (let i = 0; i < count; i++) {
			const card = document.createElement("div");
			card.className = "card skeleton";
			card.innerHTML = `
				<div class="card-media"></div>
				<div class="card-body">
					<div class="card-title" style="height: 18px; background: rgba(255,255,255,0.06); border-radius: 6px;"></div>
					<div class="card-meta" style="height: 12px; background: rgba(255,255,255,0.04); border-radius: 6px;"></div>
					<div class="card-actions">
						<div class="btn" style="height: 36px; width: 100px;"></div>
						<div class="btn" style="height: 36px; width: 120px;"></div>
					</div>
				</div>
			`;
			fragment.appendChild(card);
		}
		dom.resultsGrid.appendChild(fragment);
	}

	function downloadImage(url, title) {
		if (!url) return;
		fetch(url, { mode: "cors" })
			.then(res => res.blob())
			.then(blob => {
				const objectUrl = URL.createObjectURL(blob);
				const a = document.createElement("a");
				a.href = objectUrl;
				a.download = `${(title || "poster").replace(/\s+/g, "_")}.jpg`;
				document.body.appendChild(a);
				a.click();
				a.remove();
				URL.revokeObjectURL(objectUrl);
			})
			.catch(() => {
				// Fallback: open in new tab if download blocked due to CORS
				window.open(url, "_blank");
			});
	}

	function renderCards(items, { append } = { append: false }) {
		if (!append) {
			dom.resultsGrid.innerHTML = "";
		}
		const fragment = document.createDocumentFragment();
		for (const item of items) {
			const card = document.createElement("div");
			card.className = "card";
			const poster = item.imageUrl || "https://via.placeholder.com/400x600/0d1322/FFFFFF?text=No+Poster";
			const subtitle = [item.type ? humanizeType(item.type) : "", item.year].filter(Boolean).join(" • ");
			card.innerHTML = `
				<div class="card-media">
					<img src="${poster}" alt="${item.title} poster" loading="lazy" onerror="this.onerror=null;this.src='https://via.placeholder.com/400x600/0d1322/FFFFFF?text=No+Poster';" />
					<div class="card-badges">
						<span class="badge">${item.type ? humanizeType(item.type) : "TITLE"}</span>
						${item.year ? `<span class=\"badge\">${item.year}</span>` : ""}
					</div>
				</div>
				<div class="card-body">
					<div class="card-title">${item.title}</div>
					<div class="card-meta">${subtitle || ""}</div>
					<div class="card-actions">
						<button class="btn" data-action="download">Download poster</button>
						<a class="btn secondary" href="${item.imdbUrl || '#'}" target="_blank" rel="noopener noreferrer">Open on IMDb</a>
					</div>
				</div>
			`;
			card.querySelector("[data-action='download']").addEventListener("click", () => downloadImage(item.imageUrl, item.title));
			fragment.appendChild(card);
		}
		dom.resultsGrid.appendChild(fragment);
	}

	function syncPageSize() {
		const newSize = Number(dom.pageSizeSelect.value) || 20;
		state.pageSize = newSize;
		state.pageIndex = 0;
		update();
	}

	function clearFilters() {
		dom.typeFilter.value = "all";
		dom.yearFrom.value = "";
		dom.yearTo.value = "";
		dom.sortSelect.value = "relevance";
		dom.pageSizeSelect.value = String(state.pageSize);
		state.filterType = "all";
		state.yearFrom = undefined;
		state.yearTo = undefined;
		state.sort = "relevance";
		state.pageIndex = 0;
		update();
	}

	function readFiltersFromDom() {
		state.filterType = dom.typeFilter.value;
		state.yearFrom = dom.yearFrom.value ? Number(dom.yearFrom.value) : undefined;
		state.yearTo = dom.yearTo.value ? Number(dom.yearTo.value) : undefined;
		state.sort = dom.sortSelect.value;
	}

	function update() {
		const items = applyFiltersAndSorting(state.resultsRaw || []);
		state.results = items;
		updateButtons();
		const pageItems = paginate(items);
		renderCards(pageItems, { append: false });
		setStatus(items.length ? `${items.length} results` : state.query ? "No results." : "");
	}

	function appendMore() {
		const items = applyFiltersAndSorting(state.resultsRaw || []);
		state.results = items;
		const nextPageIndex = state.pageIndex + 1;
		const start = nextPageIndex * state.pageSize;
		const end = start + state.pageSize;
		const pageItems = items.slice(start, end);
		if (pageItems.length > 0) {
			state.pageIndex = nextPageIndex;
			renderCards(pageItems, { append: true });
		}
		updateButtons();
	}

	async function fetchSuggestions(query) {
		const trimmed = query.trim();
		if (trimmed.length < 2) {
			return { d: [] };
		}
		const firstLetter = encodeURIComponent(trimmed[0].toLowerCase());
		const encodedQuery = encodeURIComponent(trimmed);
		const url = `${IMDB_SUGGESTION_BASE}/${firstLetter}/${encodedQuery}.json`;
		// Retries with backoff
		let attempt = 0;
		const maxAttempts = 2;
		let lastError;
		while (attempt <= maxAttempts) {
			try {
				const res = await fetch(url, { mode: "cors", headers: { "Accept": "application/json" } });
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const data = await res.json();
				return data || { d: [] };
			} catch (err) {
				lastError = err;
				await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
				attempt++;
			}
		}
		throw lastError || new Error("Failed to fetch suggestions");
	}

	const debouncedSearch = debounce(doSearch, 350);

	async function doSearch(force = false) {
		const query = dom.searchInput.value || "";
		state.query = query;
		readFiltersFromDom();
		if (!force && query.trim().length < 2) {
			state.resultsRaw = [];
			state.pageIndex = 0;
			dom.resultsGrid.innerHTML = "";
			updateButtons();
			setStatus("");
			setError("");
			return;
		}
		if (state.isLoading) return;
		state.isLoading = true;
		state.appendMode = false;
		state.pageIndex = 0;
		state.lastFetchedQuery = query;
		setStatus("Loading...");
		setError("");
		dom.resultsGrid.innerHTML = "";
		renderSkeletons(state.pageSize);
		try {
			const data = await fetchSuggestions(query);
			const list = Array.isArray(data?.d) ? data.d.filter(Boolean) : [];
			state.resultsRaw = list;
			update();
		} catch (err) {
			setError("Could not load results. Please try again.");
		} finally {
			state.isLoading = false;
		}
	}

	// Event listeners
	dom.searchInput.addEventListener("input", () => debouncedSearch());
	dom.searchInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			doSearch(true);
		}
	});
	dom.searchBtn.addEventListener("click", () => doSearch(true));
	dom.cancelSearchBtn.addEventListener("click", () => {
		dom.searchInput.value = "";
		doSearch(true);
		dom.searchInput.focus();
	});
	dom.typeFilter.addEventListener("change", () => { state.pageIndex = 0; update(); });
	dom.yearFrom.addEventListener("change", () => { state.pageIndex = 0; update(); });
	dom.yearTo.addEventListener("change", () => { state.pageIndex = 0; update(); });
	dom.sortSelect.addEventListener("change", () => { state.pageIndex = 0; update(); });
	dom.pageSizeSelect.addEventListener("change", syncPageSize);
	dom.clearFiltersBtn.addEventListener("click", clearFilters);
	dom.prevPageBtn.addEventListener("click", () => {
		if (state.pageIndex > 0) {
			state.pageIndex -= 1;
			update();
		}
	});
	dom.nextPageBtn.addEventListener("click", () => {
		const totalPages = Math.ceil(state.results.length / state.pageSize) || 0;
		if (state.pageIndex < totalPages - 1) {
			state.pageIndex += 1;
			update();
		}
	});
	dom.loadMoreBtn.addEventListener("click", () => {
		appendMore();
	});

	// Initialize
	setStatus("");
	setError("");
	updateButtons();
})();