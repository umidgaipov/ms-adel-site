const header = document.querySelector(".site-header");
const menuToggle = document.querySelector(".menu-toggle");
const mobileMenu = document.querySelector("#mobileMenu");
const serviceToggles = document.querySelectorAll(".service-toggle");
const portfolioItems = document.querySelectorAll(".portfolio-item");
const dragAreas = document.querySelectorAll(".drag-scroll");
const lightbox = document.querySelector("#lightbox");
const heroImage = document.querySelector(".hero-media img");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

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

    const firstFocusable = mobileMenu.querySelector("a, button");
    if (firstFocusable) {
        firstFocusable.focus();
    }
}

function closeMobileMenu(returnFocus = true) {
    if (!menuToggle || !mobileMenu) return;
    const wasOpen = mobileMenu.classList.contains("is-open");
    if (!wasOpen) return;

    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Открыть меню");
    mobileMenu.setAttribute("aria-hidden", "true");
    mobileMenu.classList.remove("is-open");
    header?.classList.remove("is-open");
    document.body.classList.remove("menu-open");

    if (returnFocus && document.activeElement && mobileMenu.contains(document.activeElement)) {
        menuToggle.focus();
    }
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

function openLightbox(trigger) {
    if (!lightbox) return;
    lightboxTrigger = trigger || null;
    lockScroll();
    lightbox.classList.add("is-open");
    lightbox.setAttribute("aria-hidden", "false");
    lightbox.querySelector(".lightbox-close")?.focus();
}

function closeLightbox() {
    if (!lightbox || !lightbox.classList.contains("is-open")) return;
    lightbox.classList.remove("is-open");
    lightbox.setAttribute("aria-hidden", "true");
    unlockScroll();
    if (lightboxTrigger) {
        lightboxTrigger.focus();
        lightboxTrigger = null;
    }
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
    if (window.innerWidth > 980 && mobileMenu?.classList.contains("is-open")) {
        closeMobileMenu(false);
    }
});

function syncMarqueeOffsets() {
    document.querySelectorAll(".portfolio-track, .reviews-track").forEach((track) => {
        const firstDuplicate = track.querySelector(".duplicate");
        if (!firstDuplicate) return;
        track.closest(".drag-scroll")?.style.setProperty("--marquee-loop", `${firstDuplicate.offsetLeft}px`);
    });
}

const MARQUEE_SPEED = 48;

function initMarqueeAutoplay() {
    const areas = Array.from(document.querySelectorAll(".drag-scroll"));
    if (!areas.length) return;

    areas.forEach((area) => {
        area._scrollPos = area.scrollLeft;
        area.dataset.hovered = "0";

        area.addEventListener("pointerenter", (e) => {
            if (e.pointerType === "mouse") {
                area.dataset.hovered = "1";
            }
        });
        area.addEventListener("pointerleave", (e) => {
            if (e.pointerType === "mouse") {
                area.dataset.hovered = "0";
            }
        });
        area.addEventListener("focusin", () => { area.dataset.hovered = "1"; });
        area.addEventListener("focusout", () => { area.dataset.hovered = "0"; });

        area.addEventListener("scroll", () => {
            if (area.dataset.dragged === "true" || area.classList.contains("is-dragging")) {
                area._scrollPos = area.scrollLeft;
            }
        }, { passive: true });
    });

    let last = performance.now();

    function tick(now) {
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;

        if (!document.hidden) {
            areas.forEach((area) => {
                if (area.dataset.dragged === "true" || area.classList.contains("is-dragging")) {
                    return;
                }

                const loopWidth = parseFloat(area.style.getPropertyValue("--marquee-loop"));
                if (!loopWidth || loopWidth <= 0) return;

                if (typeof area._scrollPos !== "number" || isNaN(area._scrollPos)) {
                    area._scrollPos = area.scrollLeft;
                }

                const baseSpeed = reducedMotion.matches ? 16 : MARQUEE_SPEED;
                const speed = area.dataset.hovered === "1" ? baseSpeed * 0.35 : baseSpeed;

                area._scrollPos += speed * dt;
                if (area._scrollPos >= loopWidth) {
                    area._scrollPos -= loopWidth;
                }

                area.scrollLeft = area._scrollPos;
            });
        }

        requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
}

function fillMarquees() {
    document.querySelectorAll(".drag-scroll").forEach((marquee) => {
        const track = marquee.querySelector(".portfolio-track, .reviews-track");
        if (!track) return;

        const originalCards = Array.from(track.children).filter((card) => !card.classList.contains("duplicate"));
        if (!originalCards.length) return;
        if (!track.querySelector(".duplicate")) {
            originalCards.forEach((card) => {
                const clone = card.cloneNode(true);
                clone.classList.add("duplicate");
                clone.setAttribute("aria-hidden", "true");
                clone.setAttribute("tabindex", "-1");
                clone.querySelectorAll("a, button, input, select, textarea, [tabindex]").forEach((item) => item.setAttribute("tabindex", "-1"));
                clone.querySelectorAll("img").forEach((img) => { img.alt = ""; });
                track.appendChild(clone);
            });
        }
        const loopWidth = track.querySelector(".duplicate").offsetLeft;
        if (loopWidth <= 0) return;

        const neededWidth = loopWidth * 2 + marquee.offsetWidth;
        const currentWidth = track.scrollWidth;
        if (currentWidth >= neededWidth) return;

        const fragment = document.createDocumentFragment();
        let addedWidth = 0;
        let safety = 0;

        while (currentWidth + addedWidth < neededWidth && safety < 3) {
            safety++;
            originalCards.forEach((card) => {
                const clone = card.cloneNode(true);
                clone.classList.add("duplicate");
                clone.setAttribute("aria-hidden", "true");
                clone.removeAttribute("aria-label");
                clone.setAttribute("tabindex", "-1");
                clone.querySelectorAll("a, button, input, select, textarea, [tabindex]").forEach((item) => item.setAttribute("tabindex", "-1"));
                clone.querySelectorAll("img").forEach((img) => {
                    img.alt = "";
                });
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

if (mobileMenu) {
    mobileMenu.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => {
            closeMobileMenu(false);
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
        const navRect = tabsNav.getBoundingClientRect();
        const btnRect = targetBtn.getBoundingClientRect();

        const offsetLeft = btnRect.left - navRect.left;
        const btnWidth = btnRect.width;

        indicator.style.transform = `translateX(${offsetLeft}px)`;
        indicator.style.width = `${btnWidth}px`;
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

    // Initial positioning in rAF without blocking
    requestAnimationFrame(() => {
        updateIndicator(tabButtons[currentIndex]);
    });

    window.switchServiceTab = switchTab;
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDirectionAwareTabs);
} else {
    initDirectionAwareTabs();
}

document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (event) => {
        const rawHref = link.getAttribute("href");

        if (!rawHref || rawHref === "#") {
            return;
        }

        const tabLinks = {
            "#eyelashes": 0,
            "#permanent": 1,
            "#laser": 2,
        };

        if (tabLinks[rawHref] !== undefined) {
            event.preventDefault();
            if (typeof window.switchServiceTab === "function") {
                window.switchServiceTab(tabLinks[rawHref], true);
            }
            const servicesSection = document.querySelector("#services");
            if (servicesSection) {
                servicesSection.scrollIntoView({ behavior: smoothScrollBehavior(), block: "start" });
            }
            return;
        }

        const target = document.querySelector(rawHref);

        if (!target) {
            return;
        }

        event.preventDefault();
        target.scrollIntoView({ behavior: smoothScrollBehavior(), block: "start" });

        if (window.location.hash) {
            history.replaceState(null, "", window.location.pathname + window.location.search);
        }
    });
});

document.querySelectorAll(".faq-question").forEach((btn) => {
    const item = btn.closest(".faq-item");
    if (!item) return;

    btn.addEventListener("click", () => {
        const expanded = btn.getAttribute("aria-expanded") === "true";
        document.querySelectorAll(".faq-item.is-open").forEach((openItem) => {
            if (openItem !== item) {
                openItem.classList.remove("is-open");
                openItem.querySelector(".faq-question")?.setAttribute("aria-expanded", "false");
            }
        });

        btn.setAttribute("aria-expanded", String(!expanded));
        item.classList.toggle("is-open", !expanded);
    });
});

document.addEventListener("click", (event) => {
    const item = event.target.closest(".portfolio-item");
    if (!item) return;

    if (item.closest(".drag-scroll")?.dataset.dragged === "true") {
        event.preventDefault();
        return;
    }

    const img = item.querySelector("img");
    if (!img || !lightbox) return;

    const lightboxImg = lightbox.querySelector("img");
    const lightboxCaption = lightbox.querySelector("p");

    if (lightboxImg) {
        lightboxImg.src = img.src;
        lightboxImg.alt = img.alt || item.dataset.title || "";
    }
    if (lightboxCaption) {
        lightboxCaption.textContent = item.dataset.title || img.alt || "";
    }

    openLightbox(item);
});

dragAreas.forEach((area) => {
    let startX = 0;
    let startScroll = 0;
    let isPointerDown = false;
    let moved = false;

    area.addEventListener("scroll", () => {
        const loopWidth = parseFloat(area.style.getPropertyValue("--marquee-loop"));
        if (!loopWidth || loopWidth <= 0) return;

        if (area.scrollLeft >= loopWidth) {
            area.scrollLeft -= loopWidth;
        }
    }, { passive: true });

    area.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
            return;
        }

        isPointerDown = true;
        moved = false;
        startX = event.clientX;
        startScroll = area.scrollLeft;
        area.dataset.dragged = "false";
        area.classList.add("is-dragging");
        try {
            area.setPointerCapture(event.pointerId);
        } catch (_) {}
    });

    area.addEventListener("pointermove", (event) => {
        if (!isPointerDown) {
            return;
        }

        const delta = event.clientX - startX;
        if (Math.abs(delta) > 5) {
            moved = true;
            area.dataset.dragged = "true";
        }
        const loopWidth = parseFloat(area.style.getPropertyValue("--marquee-loop"));
        let next = startScroll - delta;

        if (loopWidth > 0) {
            if (next >= loopWidth) {
                next -= loopWidth;
                startScroll -= loopWidth;
            } else if (next < 0) {
                next += loopWidth;
                startScroll += loopWidth;
            }
        }

        area.scrollLeft = next;
    });

    function endDrag(event) {
        if (!isPointerDown) {
            return;
        }

        isPointerDown = false;
        area.classList.remove("is-dragging");
        if (area.hasPointerCapture && area.hasPointerCapture(event.pointerId)) {
            try {
                area.releasePointerCapture(event.pointerId);
            } catch (_) {}
        }

        if (event.pointerType !== "mouse") {
            area.dataset.paused = "0";
        }

        if (!moved) {
            area.dataset.dragged = "false";
            area._scrollPos = area.scrollLeft;
            return;
        }

        area.dataset.dragged = "true";
        window.setTimeout(() => {
            area.dataset.dragged = "false";
            area._scrollPos = area.scrollLeft;
        }, 200);
    }

    area.addEventListener("pointerup", endDrag);
    area.addEventListener("pointercancel", endDrag);
    area.addEventListener("pointerleave", (event) => {
        if (isPointerDown && event.pointerType === "mouse") {
            endDrag(event);
        }
    });
});

lightbox?.addEventListener("click", (event) => {
    if (event.target === lightbox || event.target.classList.contains("lightbox-close")) {
        closeLightbox();
    }
});

function trapFocus(container, event) {
    const focusables = Array.from(container.querySelectorAll("button, a[href]")).filter((el) => el.getClientRects().length > 0);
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

const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
        if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
        }
    });
}, {
    threshold: 0.12,
    rootMargin: "0px 0px -70px 0px"
});

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

if (prefersReducedMotion.matches) {
    document.querySelectorAll(".reveal").forEach((element) => {
        element.classList.add("is-visible");
    });
} else {
    document.querySelectorAll(".reveal").forEach((element) => {
        revealObserver.observe(element);
    });
}

function smoothScrollBehavior() {
    return prefersReducedMotion.matches ? "auto" : "smooth";
}
