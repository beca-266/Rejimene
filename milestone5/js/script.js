$(function () {
  const API = "https://openlibrary.org";
  const PAGE_SIZE = 10;
  const MAX_RESULTS = 50;
  const detailsPanel = $("#details-panel");
  const detailsPlaceholder = detailsPanel.html();
  const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
  let searchBooks = [];
  let currentPage = 1;
  let currentQuery = "";
  let searchRequest;
  let collectionBooks = [];
  let collectionLoading = false;
  let collectionLoaded = false;
  let detailSelection;

  function getJSON(path, data) {
    return $.ajax({ url: API + path, data, dataType: "json", timeout: 15000 });
  }

  function coverURL(id, size = "M") {
    return id > 0 ? "https://covers.openlibrary.org/b/id/" + id + "-" + size + ".jpg?default=false" : "";
  }

  function normalizeBook(book) {
    const workId = (book.key || "").replace(/^\/?works\//, "");
    return {
      workId,
      title: book.title || "Title unavailable",
      author: (book.author_name || (book.authors || []).map(author => author.name)).filter(Boolean).join(", "),
      year: book.first_publish_year,
      cover: coverURL(book.cover_i || book.cover_id),
      languages: book.language || []
    };
  }

  function render(target, template, data) {
    target.html(Mustache.render($(template).html(), data));
    target.find("img").each(function () {
      function showFallback() {
        $(this).prop("hidden", true).siblings(".cover-fallback").prop("hidden", false);
      }
      $(this).on("error", showFallback);
      if (this.complete && !this.naturalWidth) showFallback.call(this);
    });
  }

  function renderBooks(books, target) {
    const template = $(target).hasClass("list-view") ? "#table-template" : "#book-template";
    render($(target), template, {
      books: books.map(book => ({
        ...book,
        author: book.author || "Author unavailable",
        year: book.year || "Publication year unavailable"
      }))
    });
  }

  function showStatus(target, message, isError = false) {
    $(target).text(message).toggleClass("error", isError);
  }

  function renderSearchPage() {
    const start = (currentPage - 1) * PAGE_SIZE;
    const pages = Math.ceil(searchBooks.length / PAGE_SIZE);
    renderBooks(searchBooks.slice(start, start + PAGE_SIZE), "#search-results");
    $("#previous-page").prop("disabled", currentPage === 1);
    $("#next-page").prop("disabled", currentPage === pages);
    $("#page-number").text("Page " + currentPage + " of " + pages);
    $("#pagination").prop("hidden", false);
  }

  $("#search-form").on("submit", function (event) {
    event.preventDefault();
    const query = $("#search-input").val().trim();
    if (!query) return;
    currentQuery = query;
    searchRequest?.abort();
    $(".tab[data-section=search-section]").trigger("click");
    currentPage = 1;
    searchBooks = [];
    $("#search-results").empty();
    $("#pagination").prop("hidden", true);
    $("#search-summary").text("");
    showStatus("#search-status", "Searching Open Library…");
    searchRequest = getJSON("/search.json", {
      q: query,
      limit: MAX_RESULTS,
      fields: "key,title,author_name,first_publish_year,cover_i,language"
    }).done(function (data) {
      searchBooks = (data.docs || []).slice(0, MAX_RESULTS).map(normalizeBook);
      if (!searchBooks.length) {
        showStatus("#search-status", "No books found for “" + currentQuery + "”. Try another title, author, or keyword.");
        return;
      }
      showStatus("#search-status", "");
      $("#search-summary").text("Showing " + searchBooks.length + " results for “" + currentQuery + "”");
      renderSearchPage();
    }).fail(function (_, status) {
      if (status !== "abort") showStatus("#search-status", "Unable to load search results. Please try again.", true);
    });
  });

  $("#pagination").on("click", "button", function () {
    currentPage += this.id === "previous-page" ? -1 : 1;
    renderSearchPage();
    if (this.disabled) $(this).siblings("button").trigger("focus");
  });

  function loadCollection() {
    if (collectionLoaded || collectionLoading) return;
    collectionLoading = true;
    showStatus("#collection-status", "Loading the Fantasy collection…");
    getJSON("/subjects/fantasy.json", { limit: 10 }).done(function (data) {
      collectionBooks = (data.works || []).slice(0, 10).map(normalizeBook);
      collectionLoaded = true;
      showStatus("#collection-status", collectionBooks.length ? "" : "No books are available in this collection right now.");
      renderBooks(collectionBooks, "#collection-results");
    }).fail(function () {
      showStatus("#collection-status", "Unable to load the collection. Select Fantasy collection to retry.", true);
    }).always(function () {
      collectionLoading = false;
    });
  }

  $(".tabs").on("click", ".tab", function () {
    const section = this.dataset.section;
    $(this).siblings(".tab").removeClass("active").attr("aria-pressed", false);
    $(this).addClass("active").attr("aria-pressed", true);
    $(".content-section").addClass("hidden");
    $("#" + section).removeClass("hidden");
    if (section === "collection-section") loadCollection();
  });

  $(".view-controls").on("click", ".view-btn", function () {
    $(this).siblings(".view-btn").removeClass("active").attr("aria-pressed", false);
    $(this).addClass("active").attr("aria-pressed", true);
    const target = this.dataset.target;
    $("#" + target).toggleClass("list-view", this.dataset.view === "list");
    if (target === "search-results" && searchBooks.length) renderSearchPage();
    if (target === "collection-results" && collectionBooks.length) renderBooks(collectionBooks, "#collection-results");
  });

  function renderDetails(selection, work = {}, authors = [], error = "") {
    if (detailSelection !== selection) return;
    const { book } = selection;
    const coverId = (work.covers || []).find(id => id > 0);
    const languageCodes = book.languages.filter(code => /^[a-z]{2,3}$/i.test(code));
    const languages = [...new Set(languageCodes.map(code => languageNames.of(code)))];
    const description = typeof work.description === "string" ? work.description : work.description?.value;
    render(detailsPanel, "#details-template", {
      title: work.title || book.title,
      workId: /^OL\d+W$/.test(book.workId) ? book.workId : "",
      author: book.author || authors.join(", ") || "Author information unavailable.",
      cover: coverURL(coverId, "L") || book.cover,
      description: description?.trim() || "No description is available for this book.",
      subjects: (work.subjects || []).slice(0, 10).join(", ") || "No subjects listed.",
      publishInfo: work.first_publish_date || book.year
        ? "First published: " + (work.first_publish_date || book.year)
        : "Publication information unavailable.",
      language: languages.length ? "Languages across editions: " + languages.join(", ") : "",
      error
    });
  }

  $(".book-grid").on("click", ".book-select", function () {
    const books = this.closest("#search-results") ? searchBooks : collectionBooks;
    const book = books.find(item => item.workId === this.dataset.workId);
    if (!book) return;

    const selection = { book, trigger: this };
    detailSelection = selection;
    detailsPanel.html('<p class="status" role="status">Loading book details…</p>');
    detailsPanel.trigger("focus");
    detailsPanel[0].scrollIntoView({ block: "nearest" });
    if (!/^OL\d+W$/.test(book.workId)) {
      renderDetails(selection, {}, [], "An Open Library work record is unavailable for this result.");
      return;
    }

    getJSON("/works/" + book.workId + ".json").done(async function (work) {
      if (detailSelection !== selection) return;
      const authorKeys = book.author ? [] : (work.authors || [])
        .map(role => role.author?.key)
        .filter(key => /^\/authors\/OL\d+A$/.test(key || ""));
      const responses = await Promise.allSettled(authorKeys.map(key => getJSON(key + ".json")));
      const authors = responses.flatMap(response => response.value?.name || []);
      renderDetails(selection, work, authors);
    }).fail(function () {
      renderDetails(selection, {}, [], "Unable to retrieve additional details. Select the book to retry.");
    });
  });

  $(".navbar-nav").on("click", ".nav-link", function (event) {
    event.preventDefault();
    const collection = this.hash === "#collection-section";
    const section = collection ? "collection-section" : "search-section";
    $(".tab[data-section=" + section + "]").trigger("click");
    bootstrap.Collapse.getInstance("#siteNav")?.hide();
    if (collection) $(".tab[data-section=collection-section]").trigger("focus");
    else $("#search-input").trigger("focus");
  });

  detailsPanel.on("click", "#close-details", function () {
    const trigger = detailSelection.trigger;
    detailSelection = undefined;
    detailsPanel.html(detailsPlaceholder);
    if (trigger.offsetParent) trigger.focus();
    else $(".tab.active").trigger("focus");
  });
});
