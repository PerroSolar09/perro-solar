//==================================================
// MENÚ HAMBURGUESA · CONCIERTOS
// La boletería del evento anterior fue retirada de esta página.
//==================================================

const menuToggle = document.querySelector(".menu-toggle");
const nav = document.querySelector("nav");

if (menuToggle && nav) {
    menuToggle.addEventListener("click", () => nav.classList.toggle("active"));
    nav.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => nav.classList.remove("active"));
    });
}
