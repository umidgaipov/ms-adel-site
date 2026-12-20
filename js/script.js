const header = document.querySelector(".site-header");
const menuToggle = document.querySelector(".menu-toggle");
const mobileMenu = document.querySelector("#mobileMenu");
const mobileMenuClose = mobileMenu?.querySelector(".mobile-menu-close") || null;
const dragAreas = document.querySelectorAll(".drag-scroll");
const lightbox = document.querySelector("#lightbox");
const lightboxImg = lightbox?.querySelector(".lightbox-image") || lightbox?.querySelector("img") || null;
const lightboxCaption = lightbox?.querySelector(".lightbox-caption") || lightbox?.querySelector("p") || null;
const lightboxLoading = lightbox?.querySelector(".lightbox-loading") || null;
const lightboxError = lightbox?.querySelector(".lightbox-error") || null;
const lightboxRetry = lightbox?.querySelector(".lightbox-retry") || null;
const heroImage = document.querySelector(".hero-media img");
const reducedMotion = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };

const inertBackgroundMap = new WeakMap();

function setBackgroundInert(activeDialog, isInert) {
    const body = document.body;
    if (!body || !body.children) return;

    if (isInert) {
        const saved = [];
        Array.from(body.children).forEach((child) => {
            if (child === activeDialog || child.tagName === "SCRIPT") return;
            if (!child.inert) {
                child.inert = true;
                child.setAttribute?.("inert", "");
                saved.push(child);
            }
        });
        inertBackgroundMap.set(activeDialog, saved);
    } else {
        const saved = inertBackgroundMap.get(activeDialog);
        if (saved) {
            saved.forEach((child) => {
                child.inert = false;
                child.removeAttribute?.("inert");
            });
            inertBackgroundMap.delete(activeDialog);
        } else {
            Array.from(body.children).forEach((child) => {
                if (child === activeDialog || child.tagName === "SCRIPT") return;
                child.inert = false;
                child.removeAttribute?.("inert");
            });
        }
    }
}

function isNaturallyFocusable(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(tag)) return true;
    const attr = el.getAttribute?.("tabindex");
    return attr !== null && attr !== undefined && attr !== "-1";
}

function focusElementWithoutScroll(el) {
    if (!el || typeof el.focus !== "function") return;
    if (!isNaturallyFocusable(el) && !el.hasAttribute?.("tabindex")) {
        el.setAttribute?.("tabindex", "-1");
    }
    try {
        el.focus({ preventScroll: true });
    } catch (_) {
        el.focus();
    }
}

let isScrolled = false;
let scrollTicking = false;

function setHeaderState() {
    if (!header) return;
    const scrolled = window.scrollY > 24;
    if (scrolled !== isScrolled) {
        isScrolled = scrolled;
        header.classList.toggle("is-scrolled", isScrolled);
    }
}

function openMobileMenu() {
    if (!menuToggle || !mobileMenu) return;
    menuToggle.setAttribute("aria-expanded", "true");
    menuToggle.setAttribute("aria-label", "Закрыть меню");
    mobileMenu.setAttribute("aria-hidden", "false");
    mobileMenu.classList.add("is-open");
    header?.classList.add("is-open");
    document.body.classList.add("menu-open");
    setBackgroundInert(mobileMenu, true);

    const firstFocusable = mobileMenu.querySelector(".mobile-menu-close, button, a[href]");
    if (firstFocusable) {
        firstFocusable.focus();
    }
}

function closeMobileMenu(returnFocus = true, focusTarget = null) {
    if (!menuToggle || !mobileMenu) return;
    const wasOpen = mobileMenu.classList.contains("is-open");
    if (!wasOpen) return;

    const focusWasInside = Boolean(document.activeElement && mobileMenu.contains(document.activeElement));

    setBackgroundInert(mobileMenu, false);
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Открыть меню");

    if (focusTarget) {
        focusElementWithoutScroll(focusTarget);
    } else if (returnFocus && (focusWasInside || !document.activeElement)) {
        menuToggle.focus();
    }

    mobileMenu.classList.remove("is-open");
    header?.classList.remove("is-open");
    document.body.classList.remove("menu-open");
    mobileMenu.setAttribute("aria-hidden", "true");
}

function toggleMobileMenu() {
    if (!menuToggle) return;
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    if (isOpen) {
        closeMobileMenu();
    } else {
        openMobileMenu();
    }
}

let lightboxTrigger = null;
let currentLightboxSrc = "";
let currentLightboxAlt = "";
let lightboxLoadToken = 0;

function lockScroll() {
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
        document.body.style.paddingRight = `${scrollbarWidth}px`;
        document.querySelector(".site-header")?.style.setProperty("padding-right", `${scrollbarWidth}px`);
    }
}

function unlockScroll() {
    document.body.style.overflow = "";
    document.body.style.paddingRight = "";
    document.querySelector(".site-header")?.style.removeProperty("padding-right");
}

function isValidFocusReturnTarget(el) {
    if (!el || typeof el.focus !== "function") return false;
    if (el.classList?.contains("duplicate")) return false;
    if (el.getAttribute?.("aria-hidden") === "true") return false;
    return true;
}

function setLightboxState(state) {
    if (!lightbox) return;
    if (lightbox.dataset) {
        lightbox.dataset.state = state;
    }
    if (lightboxImg) {
        lightboxImg.hidden = state === "error" || state === "idle";
        lightboxImg.classList?.toggle("is-loading", state === "loading");
    }
    if (lightboxLoading) {
        lightboxLoading.hidden = state !== "loading";
    }
    if (lightboxError) {
        lightboxError.hidden = state !== "error";
    }
}

function loadLightboxImage(src, alt) {
    if (!lightboxImg) return;
    const token = ++lightboxLoadToken;
    currentLightboxSrc = src || "";
    currentLightboxAlt = alt || "";

    setLightboxState("loading");

    lightboxImg.onload = () => {
        if (token !== lightboxLoadToken) return;
        setLightboxState("loaded");
    };

    lightboxImg.onerror = () => {
        if (token !== lightboxLoadToken) return;
        setLightboxState("error");
    };

    lightboxImg.alt = currentLightboxAlt;
    if (currentLightboxSrc) {
        lightboxImg.src = currentLightboxSrc;
        if (lightboxImg.complete === true && lightboxImg.naturalWidth > 0) {
            setLightboxState("loaded");
        }
    } else {
        setLightboxState("error");
    }
}

function openLightbox(trigger, media = null) {
    if (!lightbox) return;
    lightboxTrigger = isValidFocusReturnTarget(trigger) ? trigger : null;

    if (media) {
        if (lightboxCaption) {
            lightboxCaption.textContent = media.caption || "";
        }
        loadLightboxImage(media.src, media.alt);
    }

    lockScroll();
    lightbox.classList.add("is-open");
    lightbox.setAttribute("aria-hidden", "false");
    setBackgroundInert(lightbox, true);
    lightbox.querySelector(".lightbox-close")?.focus();
}

function closeLightbox() {
    if (!lightbox || !lightbox.classList.contains("is-open")) return;
    setBackgroundInert(lightbox, false);
    unlockScroll();

    const focusTarget = lightboxTrigger;
    lightboxTrigger = null;
    if (isValidFocusReturnTarget(focusTarget)) {
        focusTarget.focus();
    }

    lightbox.classList.remove("is-open");
    lightbox.setAttribute("aria-hidden", "true");

    lightboxLoadToken++;
    currentLightboxSrc = "";
    currentLightboxAlt = "";
    if (lightboxImg) {
        lightboxImg.onload = null;
        lightboxImg.onerror = null;
        if (typeof lightboxImg.removeAttribute === "function") {
            lightboxImg.removeAttribute("src");
        }
        lightboxImg.alt = "";
    }
    if (lightboxCaption) {
        lightboxCaption.textContent = "";
    }
    setLightboxState("idle");
}

if (lightboxRetry) {
    lightboxRetry.addEventListener("click", () => {
        if (!currentLightboxSrc || !lightboxImg) return;
        if (typeof lightboxImg.removeAttribute === "function") {
            lightboxImg.removeAttribute("src");
        }
        loadLightboxImage(currentLightboxSrc, currentLightboxAlt);
    });
}

function updateHeroParallax() {
    if (!heroImage || window.innerWidth <= 980 || reducedMotion.matches) {
        if (heroImage && heroImage.style.transform) {
            heroImage.style.transform = "";
        }
        return;
    }

    const offset = Math.min(window.scrollY * 0.08, 34);
    heroImage.style.transform = `translateY(${offset}px) scale(1.02)`;
}

function onScroll() {
    if (!scrollTicking) {
        window.requestAnimationFrame(() => {
            setHeaderState();
            updateHeroParallax();
            scrollTicking = false;
        });
        scrollTicking = true;
    }
}

window.addEventListener("scroll", onScroll, { passive: true });

window.addEventListener("resize", () => {
    if (window.innerWidth > 1280 && mobileMenu?.classList.contains("is-open")) {
        const focusWasInside = Boolean(document.activeElement && mobileMenu.contains(document.activeElement));
        const desktopFocusTarget = focusWasInside
            ? (document.querySelector(".brand") || document.querySelector(".nav a[href]"))
            : null;
        closeMobileMenu(false, desktopFocusTarget);
    }
});

function getMarqueeLoopWidth(area) {
    const loopWidth = parseFloat(area?.style?.getPropertyValue?.("--marquee-loop"));
    return Number.isFinite(loopWidth) && loopWidth > 0 ? loopWidth : 0;
}

function syncMarqueeOffsets() {
    document.querySelectorAll(".portfolio-track, .reviews-track").forEach((track) => {
        const firstDuplicate = track.querySelector(".duplicate");
        if (!firstDuplicate) return;
        track.closest(".drag-scroll")?.style.setProperty("--marquee-loop", `${firstDuplicate.offsetLeft}px`);
    });
}

const MARQUEE_SPEED = 48;
const marqueeStates = [];
const marqueeStateMap = new WeakMap();
let marqueeRafId = null;
let marqueeLastTime = 0;
let isMarqueeAutoScrolling = false;
let marqueeObserver = null;

function canRunMarquee(state) {
    return !reducedMotion.matches
        && !document.hidden
        && !state.paused
        && !state.hovered
        && !state.focused
        && !state.dragging
        && state.inView
        && getMarqueeLoopWidth(state.area) > 0;
}

function stopMarqueeLoop() {
    if (marqueeRafId !== null) {
        if (typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(marqueeRafId);
        }
        marqueeRafId = null;
    }
}

function tickMarquees(now) {
    marqueeRafId = null;
    const dt = Math.min(Math.max((now - marqueeLastTime) / 1000, 0), 0.05);
    marqueeLastTime = now;

    let anyRunning = false;
    isMarqueeAutoScrolling = true;
    try {
        marqueeStates.forEach((state) => {
            if (!canRunMarquee(state)) {
                state.wasRunning = false;
                return;
            }
            anyRunning = true;
            const loopWidth = getMarqueeLoopWidth(state.area);
            if (typeof state.scrollPos !== "number" || Number.isNaN(state.scrollPos)) {
                state.scrollPos = state.area.scrollLeft;
            }
            state.scrollPos += MARQUEE_SPEED * dt;
            if (state.scrollPos >= loopWidth) {
                state.scrollPos -= loopWidth;
            }
            state.area.scrollLeft = state.scrollPos;
            state.area._scrollPos = state.scrollPos;
        });
    } finally {
        isMarqueeAutoScrolling = false;
    }

    if (anyRunning) {
        marqueeRafId = requestAnimationFrame(tickMarquees);
    }
}

function syncMarqueeController() {
    if (!marqueeStates.length) return;

    let anyRunning = false;
    marqueeStates.forEach((state) => {
        const running = canRunMarquee(state);
        if (running && !state.wasRunning) {
            state.scrollPos = state.area.scrollLeft;
            state.area._scrollPos = state.scrollPos;
        }
        state.wasRunning = running;
        if (running) {
            anyRunning = true;
        }
    });

    if (!anyRunning) {
        stopMarqueeLoop();
        return;
    }

    if (marqueeRafId === null) {
        marqueeLastTime = performance.now();
        marqueeRafId = requestAnimationFrame(tickMarquees);
    }
}

function getMarqueeStep(area) {
    const firstCard = area.querySelector(".portfolio-item, .review-card");
    if (firstCard && firstCard.offsetWidth > 0) {
        const track = firstCard.parentElement;
        let gap = 20;
        if (track && typeof window.getComputedStyle === "function") {
            const parsedGap = parseFloat(window.getComputedStyle(track).gap);
            if (Number.isFinite(parsedGap) && parsedGap >= 0) {
                gap = parsedGap;
            }
        }
        return firstCard.offsetWidth + gap;
    }
    return 320;
}

function stepMarquee(state, direction) {
    const area = state.area;
    const loopWidth = getMarqueeLoopWidth(area);
    const step = getMarqueeStep(area);
    let next = area.scrollLeft + direction * step;

    if (loopWidth > 0) {
        while (next >= loopWidth) next -= loopWidth;
        while (next < 0) next += loopWidth;
    } else {
        const maxScroll = Math.max(0, (area.scrollWidth || 0) - (area.clientWidth || 0));
        next = Math.max(0, Math.min(next, maxScroll));
    }

    state.scrollPos = next;
    area._scrollPos = next;
    area.scrollLeft = next;
}

function updatePauseButtonUI(state) {
    const btn = state.pauseBtn;
    if (!btn) return;
    const labelName = btn.dataset?.marqueeLabel || btn.getAttribute?.("data-marquee-label") || "";
    const suffix = labelName ? `: ${labelName}` : "";
    btn.setAttribute("aria-pressed", String(state.paused));
    btn.textContent = state.paused ? "Возобновить" : "Пауза";
    btn.setAttribute("aria-label", state.paused ? `Возобновить автопрокрутку${suffix}` : `Пауза автопрокрутки${suffix}`);
}

function initMarqueeAutoplay() {
    const areas = Array.from(document.querySelectorAll(".drag-scroll"));
    if (!areas.length) return;

    areas.forEach((area) => {
        const areaId = area.id || area.getAttribute?.("id") || "";
        const controlButtons = areaId
            ? Array.from(document.querySelectorAll(`[aria-controls="${areaId}"]`))
            : [];
        const controlsGroup = controlButtons[0]?.closest?.(".marquee-controls") || null;
        const prevBtn = controlButtons.find((btn) => (btn.dataset?.marqueeAction || btn.getAttribute?.("data-marquee-action")) === "prev") || null;
        const nextBtn = controlButtons.find((btn) => (btn.dataset?.marqueeAction || btn.getAttribute?.("data-marquee-action")) === "next") || null;
        const pauseBtn = controlButtons.find((btn) => (btn.dataset?.marqueeAction || btn.getAttribute?.("data-marquee-action")) === "pause") || null;

        const state = {
            area,
            controls: controlsGroup,
            prevBtn,
            nextBtn,
            pauseBtn,
            hovered: false,
            focused: false,
            paused: false,
            dragging: false,
            inView: true,
            scrollPos: area.scrollLeft || 0,
            wasRunning: false
        };

        area._scrollPos = state.scrollPos;
        if (area.dataset) {
            area.dataset.hovered = "0";
        }

        marqueeStates.push(state);
        marqueeStateMap.set(area, state);

        area.addEventListener("pointerenter", (e) => {
            if (e.pointerType === "mouse") {
                state.hovered = true;
                if (area.dataset) area.dataset.hovered = "1";
                syncMarqueeController();
            }
        });
        area.addEventListener("pointerleave", (e) => {
            if (e.pointerType === "mouse") {
                state.hovered = false;
                if (area.dataset) area.dataset.hovered = "0";
                syncMarqueeController();
            }
        });

        const onFocusIn = () => {
            state.focused = true;
            syncMarqueeController();
        };
        const onFocusOut = (e) => {
            const nextFocus = e?.relatedTarget || null;
            state.focused = Boolean(nextFocus && (area.contains?.(nextFocus) || controlsGroup?.contains?.(nextFocus)));
            syncMarqueeController();
        };

        area.addEventListener("focusin", onFocusIn);
        area.addEventListener("focusout", onFocusOut);
        if (controlsGroup) {
            controlsGroup.addEventListener("focusin", onFocusIn);
            controlsGroup.addEventListener("focusout", onFocusOut);
        }

        if (prevBtn) {
            prevBtn.addEventListener("click", () => {
                stepMarquee(state, -1);
                syncMarqueeController();
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener("click", () => {
                stepMarquee(state, 1);
                syncMarqueeController();
            });
        }
        if (pauseBtn) {
            updatePauseButtonUI(state);
            pauseBtn.addEventListener("click", () => {
                state.paused = !state.paused;
                updatePauseButtonUI(state);
                syncMarqueeController();
            });
        }
    });

    if (typeof IntersectionObserver === "function") {
        try {
            marqueeObserver = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    const state = marqueeStateMap.get(entry.target);
                    if (!state) return;
                    state.inView = Boolean(entry.isIntersecting || entry.intersectionRatio > 0);
                });
                syncMarqueeController();
            }, { threshold: 0.01 });

            marqueeStates.forEach((state) => {
                marqueeObserver.observe(state.area);
            });
        } catch (_) {
            marqueeStates.forEach((state) => {
                state.inView = true;
            });
        }
    }

    document.addEventListener("visibilitychange", syncMarqueeController);
    syncMarqueeController();
}

function handleReducedMotionChange() {
    updateHeroParallax();
    syncMarqueeController();
}

if (typeof reducedMotion.addEventListener === "function") {
    reducedMotion.addEventListener("change", handleReducedMotionChange);
} else if (typeof reducedMotion.addListener === "function") {
    reducedMotion.addListener(handleReducedMotionChange);
}

function markCloneElement(clone, originIndex) {
    clone.classList.add("duplicate");
    clone.setAttribute("aria-hidden", "true");
    clone.setAttribute("tabindex", "-1");
    clone.setAttribute("data-origin-index", String(originIndex));
    if (clone.dataset) {
        clone.dataset.originIndex = String(originIndex);
    }
    clone.removeAttribute("aria-label");
    clone.querySelectorAll("a, button, input, select, textarea, [tabindex]").forEach((item) => {
        item.setAttribute("tabindex", "-1");
    });
    clone.querySelectorAll("img").forEach((img) => {
        img.alt = "";
    });
}

function resolveOriginItem(item) {
    if (!item) return null;
    if (!item.classList?.contains("duplicate")) {
        return item;
    }

    const originIndex = item.dataset?.originIndex ?? item.getAttribute?.("data-origin-index");
    const track = item.closest?.(".portfolio-track, .reviews-track") || item.parentElement || null;
    if (!track || originIndex === null || originIndex === undefined || originIndex === "") {
        return null;
    }

    const candidates = Array.from(track.querySelectorAll?.(".portfolio-item") || track.children || []);
    return candidates.find((candidate) => {
        if (candidate.classList?.contains("duplicate")) return false;
        const candidateIndex = candidate.dataset?.originIndex ?? candidate.getAttribute?.("data-origin-index");
        return candidateIndex === String(originIndex);
    }) || null;
}

function fillMarquees() {
    document.querySelectorAll(".drag-scroll").forEach((marquee) => {
        const track = marquee.querySelector(".portfolio-track, .reviews-track");
        if (!track) return;

        const originalCards = Array.from(track.children).filter((card) => !card.classList.contains("duplicate"));
        if (!originalCards.length) return;

        originalCards.forEach((card, index) => {
            if (card.dataset) {
                card.dataset.originIndex = String(index);
            }
            card.setAttribute?.("data-origin-index", String(index));
        });

        if (!track.querySelector(".duplicate")) {
            originalCards.forEach((card, index) => {
                const clone = card.cloneNode(true);
                markCloneElement(clone, index);
                track.appendChild(clone);
            });
        }
        const firstDuplicate = track.querySelector(".duplicate");
        const loopWidth = firstDuplicate ? firstDuplicate.offsetLeft : 0;
        if (loopWidth <= 0) return;

        const neededWidth = loopWidth * 2 + marquee.offsetWidth;
        const currentWidth = track.scrollWidth;
        if (currentWidth >= neededWidth) return;

        const fragment = document.createDocumentFragment();
        let addedWidth = 0;
        let safety = 0;

        while (currentWidth + addedWidth < neededWidth && safety < 3) {
            safety++;
            originalCards.forEach((card, index) => {
                const clone = card.cloneNode(true);
                markCloneElement(clone, index);
                fragment.appendChild(clone);
            });
            addedWidth += loopWidth;
        }

        track.appendChild(fragment);
    });
}

function setupMarquees() {
    fillMarquees();
    syncMarqueeOffsets();
    syncMarqueeController();
}

let marqueesBooted = false;
function bootMarquees() {
    if (marqueesBooted) {
        setupMarquees();
        return;
    }
    marqueesBooted = true;
    setupMarquees();
    initMarqueeAutoplay();
}

function initMarqueesOnReady() {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bootMarquees);
    } else {
        bootMarquees();
    }
    window.addEventListener("load", setupMarquees, { passive: true });
}

initMarqueesOnReady();
window.addEventListener("resize", setupMarquees, { passive: true });

if (menuToggle) {
    menuToggle.addEventListener("click", toggleMobileMenu);
}

if (mobileMenuClose) {
    mobileMenuClose.addEventListener("click", () => {
        closeMobileMenu(true);
    });
}

if (mobileMenu) {
    mobileMenu.addEventListener("click", (event) => {
        if (event.target === mobileMenu) {
            closeMobileMenu(true);
        }
    });

    mobileMenu.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => {
            const rawHref = link.getAttribute("href") || "";
            if (rawHref.startsWith("#") && rawHref.length > 1) {
                let targetId = rawHref.slice(1);
                try {
                    targetId = decodeURIComponent(targetId);
                } catch (_) {}
                if (document.getElementById(targetId)) {
                    return;
                }
            }
            closeMobileMenu(true);
        });
    });
}

/* -------------------------------------------------------------
   Direction-Aware Tabs
   ------------------------------------------------------------- */
function initDirectionAwareTabs() {
    const tabsNav = document.querySelector(".tabs-nav");
    const indicator = document.querySelector(".tab-indicator");
    const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));
    const tabPanels = Array.from(document.querySelectorAll(".tab-panel"));

    if (!tabsNav || !indicator || !tabButtons.length || !tabPanels.length) {
        return;
    }

    let currentIndex = tabButtons.findIndex((btn) => btn.classList.contains("is-active"));
    if (currentIndex === -1) {
        currentIndex = 0;
    }

    function updateIndicator(targetBtn) {
        if (!targetBtn) return;
        if (typeof tabsNav.getBoundingClientRect !== "function" || typeof targetBtn.getBoundingClientRect !== "function") {
            return;
        }
        const navRect = tabsNav.getBoundingClientRect();
        const btnRect = targetBtn.getBoundingClientRect();

        const offsetLeft = btnRect.left - navRect.left;
        const btnWidth = btnRect.width;

        indicator.style.transform = `translateX(${offsetLeft}px)`;
        indicator.style.width = `${btnWidth}px`;
    }

    function scrollTabIntoWrapper(targetBtn) {
        const wrapper = tabsNav.closest?.(".tabs-nav-wrapper");
        if (!wrapper || !targetBtn) return;
        if (typeof wrapper.getBoundingClientRect !== "function" || typeof targetBtn.getBoundingClientRect !== "function") {
            return;
        }
        const wrapperRect = wrapper.getBoundingClientRect();
        const btnRect = targetBtn.getBoundingClientRect();
        const wrapperWidth = wrapper.clientWidth || wrapperRect.width || 0;
        const scrollWidth = wrapper.scrollWidth || 0;
        if (!wrapperWidth || scrollWidth <= wrapperWidth) return;

        const currentScrollLeft = wrapper.scrollLeft || 0;
        const btnLeftInWrapper = (btnRect.left - wrapperRect.left) + currentScrollLeft;
        const btnRightInWrapper = btnLeftInWrapper + btnRect.width;
        const viewRight = currentScrollLeft + wrapperWidth;

        let nextScrollLeft = currentScrollLeft;
        if (btnLeftInWrapper < currentScrollLeft) {
            nextScrollLeft = btnLeftInWrapper;
        } else if (btnRightInWrapper > viewRight) {
            nextScrollLeft = btnRightInWrapper - wrapperWidth;
        }

        if (nextScrollLeft !== currentScrollLeft) {
            wrapper.scrollLeft = Math.max(0, nextScrollLeft);
        }
    }

    function switchTab(nextIndex, animate = true) {
        if (nextIndex < 0 || nextIndex >= tabButtons.length) return;
        if (nextIndex === currentIndex && animate) return;

        const prevIndex = currentIndex;
        currentIndex = nextIndex;

        const direction = nextIndex >= prevIndex ? "right" : "left";

        tabButtons.forEach((btn, idx) => {
            const isActive = idx === currentIndex;
            btn.classList.toggle("is-active", isActive);
            btn.setAttribute("aria-selected", String(isActive));
            btn.setAttribute("tabindex", isActive ? "0" : "-1");
        });

        updateIndicator(tabButtons[currentIndex]);
        if (animate) {
            scrollTabIntoWrapper(tabButtons[currentIndex]);
        }

        tabPanels.forEach((panel, idx) => {
            if (idx === currentIndex) {
                panel.hidden = false;
                panel.classList.add("is-active");

                if (animate) {
                    panel.classList.remove("slide-in-right", "slide-in-left");
                    requestAnimationFrame(() => {
                        panel.classList.add(direction === "right" ? "slide-in-right" : "slide-in-left");
                    });
                }
            } else {
                panel.classList.remove("is-active", "slide-in-right", "slide-in-left");
                panel.hidden = true;
            }
        });
    }

    tabButtons.forEach((btn, index) => {
        btn.addEventListener("click", () => {
            switchTab(index, true);
        });
    });

    tabsNav.addEventListener("keydown", (event) => {
        let targetIndex = null;

        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            targetIndex = (currentIndex + 1) % tabButtons.length;
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault();
            targetIndex = (currentIndex - 1 + tabButtons.length) % tabButtons.length;
        } else if (event.key === "Home") {
            event.preventDefault();
            targetIndex = 0;
        } else if (event.key === "End") {
            event.preventDefault();
            targetIndex = tabButtons.length - 1;
        }

        if (targetIndex !== null) {
            tabButtons[targetIndex].focus();
            switchTab(targetIndex, true);
        }
    });

    window.addEventListener("resize", () => {
        updateIndicator(tabButtons[currentIndex]);
    }, { passive: true });

    tabsNav.closest?.(".tabs-nav-wrapper")?.classList.add("is-enhanced");
    tabPanels[0].closest?.(".tabs-panels-container")?.classList.add("is-enhanced");
    switchTab(0, false);

    // Initial positioning in rAF without blocking
    requestAnimationFrame(() => {
        updateIndicator(tabButtons[currentIndex]);
    });

    if (document.fonts && typeof document.fonts.ready?.then === "function") {
        document.fonts.ready.then(() => {
            updateIndicator(tabButtons[currentIndex]);
        }).catch(() => {});
    }
}

document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (event) => {
        const rawHref = link.getAttribute("href");

        if (!rawHref || rawHref === "#") {
            return;
        }

        let targetId = rawHref.slice(1);
        try {
            targetId = decodeURIComponent(targetId);
        } catch (_) {}

        const target = document.getElementById(targetId);

        if (!target) {
            return;
        }

        event.preventDefault();

        if (mobileMenu?.classList.contains("is-open") && mobileMenu.contains(link)) {
            closeMobileMenu(false, target);
        } else {
            focusElementWithoutScroll(target);
        }

        if (window.location.hash !== rawHref) {
            if (typeof history.pushState === "function") {
                history.pushState(null, "", rawHref);
            } else {
                window.location.hash = rawHref;
            }
        }

        target.scrollIntoView({ behavior: smoothScrollBehavior(), block: "start" });
    });
});

function setFaqState(item, isOpen) {
    if (!item) return;
    const btn = item.querySelector(".faq-question");
    const answer = item.querySelector(".faq-answer");
    item.classList.toggle("is-open", isOpen);
    btn?.setAttribute("aria-expanded", String(isOpen));
    if (answer) {
        answer.hidden = !isOpen;
    }
}

function initFaqAccordion() {
    const faqItems = Array.from(document.querySelectorAll(".faq-item"));
    if (!faqItems.length) return;

    faqItems.forEach((item) => {
        const btn = item.querySelector(".faq-question");
        if (!btn) return;

        setFaqState(item, false);

        btn.addEventListener("click", () => {
            const expanded = btn.getAttribute("aria-expanded") === "true";
            faqItems.forEach((otherItem) => {
                if (otherItem !== item) {
                    setFaqState(otherItem, false);
                }
            });
            setFaqState(item, !expanded);
        });
    });
}

document.addEventListener("click", (event) => {
    const item = event.target?.closest?.(".portfolio-item");
    if (!item) return;

    if (item.closest?.(".drag-scroll")?.dataset?.dragged === "true") {
        event.preventDefault();
        return;
    }

    if (!lightbox) return;

    const originItem = resolveOriginItem(item);
    const sourceItem = originItem || item;
    const img = sourceItem.querySelector("img") || item.querySelector("img");
    if (!img) return;

    const title = sourceItem.dataset?.title || sourceItem.getAttribute?.("data-title") || "";
    const alt = img.alt || title || "";
    const caption = title || img.alt || "";

    openLightbox(originItem, {
        src: img.getAttribute?.("src") || img.src || "",
        alt,
        caption
    });
});

dragAreas.forEach((area) => {
    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let startScrollLeft = 0;
    let isDragging = false;
    let dragged = false;
    let dragResetTimer = null;

    function clearDragResetTimer() {
        if (dragResetTimer !== null) {
            window.clearTimeout?.(dragResetTimer);
            dragResetTimer = null;
        }
    }

    function resetDraggedFlag() {
        clearDragResetTimer();
        dragged = false;
        if (area.dataset) {
            area.dataset.dragged = "false";
        }
    }

    area.addEventListener("scroll", () => {
        const loopWidth = getMarqueeLoopWidth(area);
        if (loopWidth > 0 && area.scrollLeft >= loopWidth) {
            area.scrollLeft -= loopWidth;
        }
        if (!isMarqueeAutoScrolling) {
            area._scrollPos = area.scrollLeft;
            const state = marqueeStateMap.get(area);
            if (state) {
                state.scrollPos = area.scrollLeft;
            }
        }
    }, { passive: true });

    area.addEventListener("click", (event) => {
        if (dragged) {
            resetDraggedFlag();
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);

    area.addEventListener("pointerdown", (event) => {
        if (event.button !== undefined && event.button !== 0) {
            return;
        }

        clearDragResetTimer();
        activePointerId = event.pointerId;
        startX = event.clientX;
        startY = event.clientY;
        startScrollLeft = area.scrollLeft;
        isDragging = false;
        dragged = false;
        if (area.dataset) {
            area.dataset.dragged = "false";
        }
    });

    area.addEventListener("pointermove", (event) => {
        if (activePointerId === null || event.pointerId !== activePointerId) {
            return;
        }

        const dx = event.clientX - startX;
        const dy = event.clientY - startY;

        if (!isDragging) {
            if (Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) {
                isDragging = true;
                dragged = true;
                if (area.dataset) {
                    area.dataset.dragged = "true";
                }
                area.classList.add("is-dragging");
                try {
                    area.setPointerCapture?.(event.pointerId);
                } catch (_) {}
                const state = marqueeStateMap.get(area);
                if (state) {
                    state.dragging = true;
                    syncMarqueeController();
                }
            } else {
                return;
            }
        }

        const loopWidth = getMarqueeLoopWidth(area);
        let next = startScrollLeft - dx;

        if (loopWidth > 0) {
            while (next >= loopWidth) {
                next -= loopWidth;
                startScrollLeft -= loopWidth;
            }
            while (next < 0) {
                next += loopWidth;
                startScrollLeft += loopWidth;
            }
        }

        area.scrollLeft = next;
        area._scrollPos = area.scrollLeft;
        const state = marqueeStateMap.get(area);
        if (state) {
            state.scrollPos = area.scrollLeft;
        }
    });

    function endDrag(event) {
        if (activePointerId === null) {
            return;
        }
        if (event.type !== "lostpointercapture" && event.pointerId !== activePointerId) {
            return;
        }

        const wasDragging = isDragging;
        const pointerId = activePointerId;
        activePointerId = null;
        isDragging = false;
        area.classList.remove("is-dragging");

        if (wasDragging && event.type !== "lostpointercapture" && area.hasPointerCapture?.(pointerId)) {
            try {
                area.releasePointerCapture(pointerId);
            } catch (_) {}
        }

        const state = marqueeStateMap.get(area);
        if (state) {
            state.dragging = false;
            state.scrollPos = area.scrollLeft;
            syncMarqueeController();
        }
        area._scrollPos = area.scrollLeft;

        if (!wasDragging || event.type === "pointercancel" || event.type === "lostpointercapture") {
            resetDraggedFlag();
            return;
        }

        dragged = true;
        if (area.dataset) {
            area.dataset.dragged = "true";
        }
        clearDragResetTimer();
        dragResetTimer = window.setTimeout(() => {
            resetDraggedFlag();
        }, 100);
    }

    area.addEventListener("pointerup", endDrag);
    area.addEventListener("pointercancel", endDrag);
    area.addEventListener("lostpointercapture", endDrag);
});

lightbox?.addEventListener("click", (event) => {
    if (
        event.target === lightbox
        || event.target.classList?.contains("lightbox-stage")
        || event.target.classList?.contains("lightbox-close")
    ) {
        closeLightbox();
    }
});

function trapFocus(container, event) {
    const focusables = Array.from(container.querySelectorAll("button, a[href]")).filter((el) => !el.disabled && !el.closest?.("[hidden]") && el.getClientRects().length > 0);
    if (!focusables.length) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    } else if (!container.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
    }
}

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
        if (lightbox?.classList.contains("is-open")) {
            closeLightbox();
            return;
        }
        closeMobileMenu();
        return;
    }

    if (event.key !== "Tab") return;

    const menuIsOpen = mobileMenu?.classList.contains("is-open");

    if (menuIsOpen) {
        trapFocus(mobileMenu, event);
        return;
    }

    if (lightbox?.classList.contains("is-open")) {
        trapFocus(lightbox, event);
    }
});

function initRevealObserver() {
    const revealElements = Array.from(document.querySelectorAll(".reveal"));
    if (!revealElements.length) return;

    const showAll = () => {
        revealElements.forEach((element) => {
            element.classList.remove("is-reveal-pending");
            element.classList.add("is-visible");
        });
    };

    if (reducedMotion.matches || typeof IntersectionObserver !== "function") {
        showAll();
        return;
    }

    try {
        let revealObserver;
        const revealElement = (element) => {
            if (element.classList.contains("is-visible")) return;
            element.classList.remove("is-reveal-pending");
            element.classList.add("is-visible");
            revealObserver?.unobserve(element);
        };

        revealObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    revealElement(entry.target);
                }
            });
        }, {
            threshold: 0.12,
            rootMargin: "0px 0px -70px 0px"
        });

        revealElements.forEach((element) => {
            revealObserver.observe(element);
            element.classList.add("is-reveal-pending");
            element.addEventListener("focusin", () => {
                revealElement(element);
            }, { once: true });
        });
    } catch (_) {
        showAll();
    }
}

function smoothScrollBehavior() {
    return reducedMotion.matches ? "auto" : "smooth";
}

function bootInteractiveUI() {
    initDirectionAwareTabs();
    initFaqAccordion();
    initRevealObserver();
    document.documentElement.classList?.add("js-ready");
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootInteractiveUI);
} else {
    bootInteractiveUI();
}
