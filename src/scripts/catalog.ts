import { groups, selectPage, type Group } from "../data/catalog-filters";
import { countLabel } from "../data/display";

export function initCatalog(root: HTMLElement) {
  root.querySelector(".fallback")?.remove();
  const grid = root.querySelector<HTMLUListElement>(".product-grid")!;
  const filters = root.querySelector<HTMLFormElement>("#filters")!;
  const checks = [...filters.querySelectorAll<HTMLInputElement>("input")];
  const search = document.querySelector<HTMLInputElement>('input[name="q"]')!;
  search.required = false;
  const sort = root.querySelector<HTMLSelectElement>("select")!;
  const chips = root.querySelector<HTMLElement>(".active")!;
  const status = root.querySelector<HTMLElement>('[role="status"]')!;
  const empty = root.querySelector<HTMLElement>("[data-empty]")!;
  const pagination = root.querySelector<HTMLElement>(".pagination")!;
  const toggle = root.querySelector<HTMLButtonElement>(".toggle")!;
  const apply = filters.querySelector<HTMLButtonElement>("[data-apply]")!;
  const layout = root.querySelector<HTMLElement>(".layout")!;
  const heading = root.querySelector<HTMLElement>("h1")!;

  // Keep the original SSG nodes and catalogue order, even while a page is detached.
  const cards = [...grid.querySelectorAll<HTMLLIElement>(":scope > li")].map(
    (node) => ({
      node,
      id: node.dataset.id!,
      title: node.dataset.title!,
      brand: node.dataset.brand!,
      category: node.dataset.category!,
      store: node.dataset.store!,
      direction: node.dataset.direction!,
    }),
  );
  const anchors = new Map<
    string,
    { group: Group; value: string; label: string }
  >();
  for (const card of cards) {
    for (const anchor of card.node.querySelectorAll<HTMLElement>(".anchor")) {
      const group = anchor.dataset.group as Group;
      anchors.set(anchor.id, {
        group,
        value: card[group],
        label: anchor.dataset.label!,
      });
    }
  }

  function panel(open: boolean) {
    layout.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    if (open)
      heading.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
  }
  function top() {
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start", behavior: "instant" });
  }

  function urlFor(params: URLSearchParams) {
    const query = params.toString();
    return location.pathname + (query ? "?" + query : "");
  }
  function navigate(params: URLSearchParams) {
    params.delete("page");
    const url = urlFor(params);
    if (url !== location.pathname + location.search + location.hash)
      history.pushState(null, "", url);
    update();
  }

  function paginate(params: URLSearchParams, page: number, pages: number) {
    pagination.replaceChildren();
    pagination.hidden = pages <= 1;
    if (pages <= 1) return;
    const link = (
      number: number,
      text = String(number),
      label = "Страница " + number,
    ) => {
      const next = new URLSearchParams(params);
      if (number === 1) next.delete("page");
      else next.set("page", String(number));
      const a = document.createElement("a");
      a.href = urlFor(next);
      a.textContent = text;
      a.setAttribute("aria-label", label);
      if (number === page) a.setAttribute("aria-current", "page");
      pagination.append(a);
    };
    if (page > 1) link(page - 1, "←", "Предыдущая страница");
    const start = Math.max(1, Math.min(page - 2, pages - 4));
    for (let i = start; i <= Math.min(start + 4, pages); i++) link(i);
    if (page < pages) link(page + 1, "→", "Следующая страница");
  }

  function update() {
    const params = new URLSearchParams(location.search);
    const legacy = anchors.get(location.hash.slice(1));
    if (legacy) {
      params.set(legacy.group, legacy.value);
      params.delete("page");
    }
    const query = params.get("q")?.trim() ?? "";
    search.value = query;
    sort.value = params.get("sort") ?? "";
    if (!sort.value) {
      sort.value = "";
      params.delete("sort");
    }
    chips.querySelectorAll("[data-chip]").forEach((node) => node.remove());
    function chip(key: string, value: string, label: string) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.chip = key;
      button.textContent = label;
      button.setAttribute("aria-label", "Убрать: " + label);
      button.addEventListener("click", () => {
        params.delete(key, value);
        navigate(params);
        (
          chips.querySelector<HTMLButtonElement>("[data-chip]") ?? heading
        ).focus();
      });
      chips.lastElementChild!.before(button);
    }
    if (query) chip("q", params.get("q")!, "Поиск: " + query);
    for (const group of groups) {
      for (const value of new Set(params.getAll(group))) {
        const option = checks.find(
          (box) => box.name === group && box.value === value,
        );
        const label =
          group === "direction"
            ? anchors.get("direction-" + value)?.label
            : option?.dataset.label;
        if (label) chip(group, value, label);
        else params.delete(group, value);
      }
    }
    for (const box of checks)
      box.checked = params.getAll(box.name).includes(box.value);
    chips.hidden = !chips.querySelector("[data-chip]");
    const result = selectPage(cards, params);
    if (result.page === 1) params.delete("page");
    else params.set("page", String(result.page));
    if (
      legacy ||
      params.toString() !== new URLSearchParams(location.search).toString()
    ) {
      history.replaceState(null, "", urlFor(params));
    }
    grid.replaceChildren(...result.items.map((item) => item.node));
    empty.hidden = result.total > 0;
    status.textContent = countLabel(result.total);
    apply.textContent = "Показать " + countLabel(result.total);
    paginate(params, result.page, result.pages);
  }

  search.form!.addEventListener("submit", (event) => {
    event.preventDefault();
    const params = new URLSearchParams(location.search);
    if (search.value.trim()) params.set("q", search.value.trim());
    else params.delete("q");
    navigate(params);
    panel(false);
  });
  search.addEventListener("input", () => {
    if (!search.value && new URLSearchParams(location.search).has("q"))
      search.form!.requestSubmit();
  });
  filters.addEventListener("change", () => {
    const params = new URLSearchParams(location.search);
    for (const group of ["category", "brand", "store"]) params.delete(group);
    for (const box of checks)
      if (box.checked) params.append(box.name, box.value);
    navigate(params);
  });
  sort.addEventListener("change", () => {
    const params = new URLSearchParams(location.search);
    if (sort.value) params.set("sort", sort.value);
    else params.delete("sort");
    navigate(params);
  });
  for (const button of filters.querySelectorAll<HTMLButtonElement>(".more")) {
    const original = button.textContent;
    button.addEventListener("click", () => {
      const open = button.parentElement!.classList.toggle("expanded");
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "Свернуть" : original;
    });
  }
  for (const button of root.querySelectorAll("[data-reset]")) {
    button.addEventListener("click", () => {
      panel(false);
      navigate(new URLSearchParams());
      top();
    });
  }
  toggle.addEventListener("click", () =>
    panel(!layout.classList.contains("open")),
  );
  apply.addEventListener("click", () => {
    panel(false);
    top();
  });
  filters.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && toggle.offsetWidth) {
      panel(false);
      toggle.focus();
    }
  });
  pagination.addEventListener("click", (event) => {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      !(event.target instanceof HTMLAnchorElement)
    )
      return;
    event.preventDefault();
    if (event.target.href !== location.href)
      history.pushState(null, "", event.target.href);
    update();
    top();
  });
  window.addEventListener("popstate", update);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) update();
  });
  update();
  grid.classList.add("ready");
}
