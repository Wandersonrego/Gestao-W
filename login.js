
import { auth } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-auth.js";

const ALLOWED_EMAILS = [
  "vitorarthurxxx@gmail.com",
  "wandersonkyscytha@gmail.com"
];

const loginForm = document.getElementById("loginForm");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const loginButton = document.getElementById("loginButton");
const buttonText = document.getElementById("buttonText");
const loginMessage = document.getElementById("loginMessage");
const togglePassword = document.getElementById("togglePassword");

onAuthStateChanged(auth, async (user) => {
  if (!user) return;

  const email = (user.email || "").toLowerCase();

  if (ALLOWED_EMAILS.includes(email)) {
    window.location.replace("./index.html");
  } else {
    await signOut(auth);
  }
});

togglePassword.addEventListener("click", () => {
  const mostrando = passwordInput.type === "text";

  passwordInput.type = mostrando ? "password" : "text";
  togglePassword.textContent = mostrando ? "Mostrar" : "Ocultar";
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = emailInput.value.trim().toLowerCase();
  const senha = passwordInput.value;

  loginMessage.textContent = "";
  loginButton.disabled = true;
  buttonText.textContent = "Entrando...";

  try {
    const resultado = await signInWithEmailAndPassword(
      auth,
      email,
      senha
    );

    const emailLogado = (resultado.user.email || "").toLowerCase();

    if (!ALLOWED_EMAILS.includes(emailLogado)) {
      await signOut(auth);
      loginMessage.textContent =
        "Este e-mail não tem autorização para acessar o sistema.";
      return;
    }

    window.location.replace("./index.html");

  } catch (erro) {
    console.error("Erro no login:", erro);

    const mensagens = {
      "auth/invalid-credential": "E-mail ou senha incorretos.",
      "auth/user-not-found": "Conta não encontrada.",
      "auth/wrong-password": "Senha incorreta.",
      "auth/invalid-email": "Digite um e-mail válido.",
      "auth/too-many-requests": "Muitas tentativas. Tente novamente.",
      "auth/network-request-failed": "Verifique sua conexão com a internet."
    };

    loginMessage.textContent =
      mensagens[erro.code] || "Não foi possível entrar. Tente novamente.";

  } finally {
    loginButton.disabled = false;
    buttonText.textContent = "Entrar na plataforma";
  }
});
