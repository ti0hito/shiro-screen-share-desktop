import {
	AlertTriangle,
	AppWindow,
	AtSign,
	BadgeCheck,
	Bell,
	BellOff,
	Camera,
	Cat,
	Check,
	CheckCircle2,
	ChevronDown,
	CircleHelp,
	ChevronLeft,
	ChevronRight,
	Clock,
	CodeXml,
	Copy,
	Crown,
	MessageSquare,
	createIcons,
	Download,
	ExternalLink,
	FlaskConical,
	Gamepad2,
	Eye,
	EyeOff,
	CheckCheck,
	Gauge,
	Globe,
	GraduationCap,
	Hammer,
	House,
	Hash,
	Image,
	Info,
	Keyboard,
	KeyRound,
	Layers,
	Link,
	Loader2,
	Lock,
	LogIn,
	LogOut,
	Maximize,
	Megaphone,
	Minimize,
	MicOff,
	Monitor,
	Moon,
	Pencil,
	Play,
	PlayCircle,
	Plus,
	Power,
	Radio,
	RefreshCw,
	Reply,
	RotateCw,
	ScreenShare,
	Search,
	Send,
	Settings,
	Shield,
	ShieldAlert,
	ShieldCheck,
	SlidersHorizontal,
	Sparkles,
	Square,
	Star,
	Timer,
	Sun,
	Target,
	Trash2,
	User,
	UserCheck,
	UserCog,
	UserPlus,
	Users,
	Video,
	Volume1,
	Volume2,
	VolumeX,
	Wifi,
	WifiOff,
	X,
	Zap,
} from "lucide";
import { ChatManager } from "./chatManager";
import {
	getSoundVolume,
	playUiSound,
	setSoundVolume,
	type UiSoundType,
} from "./soundManager";
import type {
	AudioCaptureMode,
	SourceType,
	StreamQualityOptions,
	WindowSource,
} from "../../types/capture";
import {
	unlinkDiscordAccount,
	updateUserSession,
	acceptFriendRequest,
	type BadgeId,
	type BadgeStats,
	checkSavedSession,
	createInviteLink,
	createRoom,
	dismissRoomInvite,
	FriendInfo,
	FriendRequest,
	getFriends,
	getOnlineUsers,
	getProfile,
	getRooms,
	getRoomStreams,
	getToken,
	getUser,
	inviteFriendToRoom,
	isAuthenticated,
	isSessionExpired,
	joinRoom,
	joinRoomByInvite,
	kickUserFromRoom,
	leaveRoom,
	listRoomInviteLinks,
	login,
	logout,
	notifyRoomStream,
	redeemInviteLink,
	register,
	rejectFriend,
	revokeInviteLink,
	type RoomInviteLink,
	RoomInfo,
	RoomInvite,
	SavedSessionResult,
	saveRememberSession,
	sendFriendRequest,
	sendHeartbeat,
	setUserBadge,
	ShiroUser,
	updateProfile,
	addRoomModerator,
	addRoomWhitelist,
	banRoomUser,
	deleteRoom,
	getRoomManageState,
	removeRoomModerator,
	removeRoomWhitelist,
	type RoomManageState,
	setRoomAccessMode,
	transferRoomOwnership,
	unbanRoomUser,
	updateRoomRolePermissions,
	updateRoomSettings,
	updateRoomUserPermission,
} from "./authManager";
import { P2PManager } from "./p2pManager";
import { Poller } from "./poller";
import { GuidedTour, type TourStep } from "./tutorial";
import { AudioPipeline } from "./audioPipeline";
import { SourcePicker } from "./sourcePicker";
import {
	AudioVisualizer,
	setupWindowControls,
} from "./uiComponents";
import { isUpdateMandatory } from "../../shared/updateConfig";

function setStreamStatus(live: boolean, text: string): void {
	const badge = document.getElementById("stream-badge");
	if (!badge) return;
	badge.textContent = text;
	badge.className = `badge ${live ? "badge-live" : "badge-offline"}`;
}
interface PollIntervals {
	heartbeat: number;
	rooms: number;
	friends: number;
	users: number;
}

const POLL_INTERVALS: { fallback: PollIntervals; withServerEvents: PollIntervals } = {
	// Servidor sem avisos em tempo real (fallback lento de salvaguarda, sem sobrecarregar a API)
	fallback: { heartbeat: 45_000, rooms: 120_000, friends: 120_000, users: 120_000 },
	// Servidor envia push completo pelo SSE (snapshots e deltas instantâneos em memória):
	// Intervalos estendidos (apenas salvaguarda); zero polling repetitivo por HTTP GET.
	withServerEvents: { heartbeat: 45_000, rooms: 600_000, friends: 600_000, users: 600_000 },
};

export const DEV_ADMIN_ID = "6ab1e7120ee994421cd420be";

/** Presets de transmissão: resolução · FPS · bitrate (kbps) */
const STREAM_PRESETS: Record<string, { resolution: string; fps: string; bitrate: string }> = {
	economia: { resolution: "720p", fps: "30", bitrate: "2500" },
	equilibrado: { resolution: "1080p", fps: "30", bitrate: "4500" },
	padrao: { resolution: "1080p", fps: "60", bitrate: "4500" },
	jogos: { resolution: "1080p", fps: "60", bitrate: "8000" },
	alta: { resolution: "1440p", fps: "60", bitrate: "10000" },
	ultra: { resolution: "4k", fps: "60", bitrate: "15000" },
};
const STREAM_QUALITY_STORAGE_KEY = "shiro-stream-quality";

/** Desenvolvedores oficiais (a API valida; aqui só controla o que aparece na tela) */
const DEVELOPER_IDS = ["6ab1e7120ee994421cd420be", "6ab20b7b889d5d620b52c89a"];

interface BadgeDef {
	name: string;
	icon: string;
	/** Texto do tooltip (recebe a última contagem das estatísticas) */
	describe: (stats: BadgeStats | undefined, viewerIsDev: boolean) => string;
}

function formatStreamTime(seconds: number): string {
	const totalMinutes = Math.floor(seconds / 60);
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return hours > 0 ? `${hours}h ${minutes}min` : `${minutes}min`;
}

/** Ordem de exibição = ordem das chaves */
const BADGE_DEFS: Record<BadgeId, BadgeDef> = {
	developer: {
		name: "Desenvolvedor",
		icon: "code-xml",
		describe: () => "Desenvolvedor oficial do Shiro Screen Share",
	},
	"early-user": {
		name: "Primeiros usuários",
		icon: "sparkles",
		describe: () => "Um dos 10 primeiros usuários do app",
	},
	"beta-tester": {
		name: "Beta Tester",
		icon: "flask-conical",
		describe: () => "Ajudou a testar o app",
	},
	"stream-24-7": {
		name: "24/7",
		icon: "timer",
		describe: (s) => `${formatStreamTime(s?.streamSeconds ?? 0)} de transmissão`,
	},
	builder: {
		name: "Construtor Civil",
		icon: "hammer",
		describe: (s) => `${s?.roomsCreated ?? 0} salas criadas`,
	},
	neighbor: {
		name: "Amigo da Vizinhança",
		icon: "house",
		// A contagem exata de amigos só aparece para os desenvolvedores
		describe: (s, viewerIsDev) => (viewerIsDev ? `20+ amigos (total atual: ${s?.friendsCount ?? 0})` : "Fez 20 amigos no app"),
	},
};

export interface SystemNotice {
	id: string;
	title: string;
	message: string;
	type: "info" | "warning" | "update";
	date: string;
}

class ShiroApp {
	private friends: FriendInfo[] = [];
	private friendRequests: FriendRequest[] = [];
	private roomInvites: RoomInvite[] = [];
	private activeRoomInvite: RoomInvite | null = null;
	private activeFriendRequest: FriendRequest | null = null;
	private sentFriendRequestUserIds: Set<string> = new Set();
	private systemNotices: SystemNotice[] = [
		{
			id: "sys-v21",
			title: "Shiro Screen Share v2.3.3",
			message: "Arquitetura WebRTC p2p multi-stream ativa com isolamento de áudio.",
			type: "info",
			date: "Sistema",
		},
	];
	private activeNotifFilter: "all" | "friends" | "invites" | "system" = "all";
	private updateState = {
		downloadedVersion: null as string | null,
		availableVersion: null as string | null,
		isChecking: false,
		downloadProgress: 0,
	};
	private streamThumbnailsCache = new Map<string, ImageData>();

	private leftSourcePicker: SourcePicker | null = null;
	private chatManager = new ChatManager();
	private mainSourcePicker: SourcePicker | null = null;

	private audioPipeline: AudioPipeline = new AudioPipeline();
	private audioVisualizer: AudioVisualizer = new AudioVisualizer();

	private p2pManager: P2PManager | null = null;

	private allSources: WindowSource[] = [];
	private selectedSourceIndex: number = -1;
	private currentVideoTrack: MediaStreamTrack | null = null;
	private previewStream: MediaStream | null = null;
	private selectedTargetUserId: string | null = null;
	private pollers: Poller[] = [];
	private heartbeatPoller: Poller | null = null;
	private roomsPoller: Poller | null = null;
	private friendsPoller: Poller | null = null;
	private usersPoller: Poller | null = null;
	private streamsPoller: Poller | null = null;
	// O servidor suporta eventos SSE/push por padrão na arquitetura moderna
	private serverSupportsEvents = true;
	private serverEventTimers = new Map<string, ReturnType<typeof setTimeout>>();
	private autoConnectRetryInterval: ReturnType<typeof setInterval> | null = null;
	private serverEventsHelloCount = 0;
	private thumbnailInterval: ReturnType<typeof setInterval> | null = null;
	private mainUiInitialized = false;
	private autoConnectInFlight = false;
	private lastUsersRenderKey = "";
	private tutorial: GuidedTour | null = null;
	private modalCloseTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
	/** Diálogos pedidos enquanto outro está aberto aguardam na fila */
	private dialogQueue: Promise<unknown> = Promise.resolve();
	/** Convite (shiro://join?invite=...) recebido antes do login: usado assim que a tela principal carregar */
	private pendingInviteCode: string | null = null;
	private mainViewReady = false;
	private refreshSpinnerCounts = new Map<string, number>();
	/** Plataforma do app (carregada no initialize). No Wayland a captura passa pelo seletor do sistema. */
	private platformInfo: { platform: string; isWayland: boolean } = { platform: "win32", isWayland: false };
	private authUiInitialized = false;
	// Indicam se já houve ao menos um carregamento bem-sucedido (para não trocar dados bons por "vazio" em falhas)
	private roomsLoaded = false;
	private usersLoaded = false;
	private friendsLoaded = false;

	private rooms: RoomInfo[] = [];
	private onlineUsers: ShiroUser[] = [];
	private currentRoom: RoomInfo | null = null;
	private targetJoinRoomId: string | null = null;
	private remoteStreams = new Map<string, { stream: MediaStream; username: string }>();
	private maximizedStreamId: string | null = null;
	private streamDeckBridgeInitialized = false;
	private activeMiniProfileUserId: string | null = null;
	private isDev = false;
	private activePopouts = new Map<string, { win?: Window; videoEl?: HTMLVideoElement; username: string; stream: MediaStream }>();

	public async initialize(): Promise<void> {
		console.log("[App] Initializing Shiro Screen Share...");
		this.blockDevToolsShortcuts(window);
		this.refreshIcons();
		this.setupLoginWindowControls();
		this.setupCustomTooltips();
		this.setupStreamDeckBridge();
		this.setupQuitCleanup();
		this.setupAboutAndLegalModals();
		this.setupBetaFeaturesHelper();
		await this.loadAppInfo();
		await this.setupDeepLinks();

		const saved = checkSavedSession();

		if (saved.autoLogin && isAuthenticated()) {
			await this.showMainView();
		} else {
			this.showLoginView(saved);
		}
	}


	private showLoginView(saved?: SavedSessionResult): void {
		const viewLogin = document.getElementById("view-login");
		const viewMain = document.getElementById("view-main");
		if (viewLogin) viewLogin.classList.remove("hidden");
		if (viewMain) viewMain.classList.add("hidden");

		if (!this.authUiInitialized) {
			this.authUiInitialized = true;
			this.setupAuthTabs();
			this.setupAuthForms();
		}

		const usernameInput = document.getElementById("login-username") as HTMLInputElement | null;
		const rememberChk = document.getElementById("login-remember-me") as HTMLInputElement | null;
		const passwordInput = document.getElementById("login-password") as HTMLInputElement | null;
		const errorEl = document.getElementById("login-error");

		if (saved?.username && usernameInput) {
			usernameInput.value = saved.username;
			if (rememberChk) rememberChk.checked = true;
			if (passwordInput) passwordInput.focus();
		}

		if (saved?.expired && errorEl) {
			errorEl.style.color = "var(--warning-color)";
			errorEl.style.background = "rgba(245, 158, 11, 0.1)";
			errorEl.style.border = "1px solid rgba(245, 158, 11, 0.3)";
			errorEl.textContent = "Sua sessão expirou após 1 ano. Digite sua senha novamente.";
			setTimeout(() => {
				void this.showAlert("Sua sessão expirou após 1 ano. Por favor, faça login novamente.");
			}, 300);
		}

		this.refreshIcons();
	}

	private sessionWatcherInterval: ReturnType<typeof setInterval> | null = null;

	private startSessionWatcher(): void {
		if (this.sessionWatcherInterval) clearInterval(this.sessionWatcherInterval);
		this.sessionWatcherInterval = setInterval(() => {
			if (isSessionExpired()) {
				if (this.sessionWatcherInterval) {
					clearInterval(this.sessionWatcherInterval);
					this.sessionWatcherInterval = null;
				}
				logout();
				this.showLoginView({ autoLogin: false, expired: true });
				void this.showAlert("Sua sessão expirou após o período de 1 ano. Você foi desconectado automaticamente.");
			}
		}, 30_000);
	}

	private blockDevToolsShortcuts(target: Window = window): void {
		target.addEventListener("keydown", (e) => {
			if (this.isDev) return; // No modo de desenvolvimento, permite abrir o DevTools normalmente
			const key = e.key.toLowerCase();
			if (
				(e.ctrlKey && e.shiftKey && (key === "i" || key === "j")) ||
				e.key === "F12" ||
				(e.ctrlKey && key === "u")
			) {
				e.preventDefault();
				e.stopPropagation();
			}
		}, true);
	}

	private setupLoginWindowControls(): void {
		document.getElementById("login-btn-minimize")?.addEventListener("click", () => {
			window.api?.minimizeWindow?.();
		});
		document.getElementById("login-btn-close")?.addEventListener("click", () => {
			window.api?.closeWindow?.();
		});
	}

	private setupCustomTooltips(): void {
		let tooltipEl = document.getElementById("app-tooltip");
		if (!tooltipEl) {
			tooltipEl = document.createElement("div");
			tooltipEl.id = "app-tooltip";
			tooltipEl.className = "app-tooltip hidden";
			tooltipEl.setAttribute("role", "tooltip");
			tooltipEl.setAttribute("aria-hidden", "true");
			document.body.appendChild(tooltipEl);
		}

		let currentTarget: HTMLElement | null = null;
		let showTimer: number | null = null;

		const hideTooltip = () => {
			if (showTimer !== null) {
				window.clearTimeout(showTimer);
				showTimer = null;
			}
			if (tooltipEl) {
				tooltipEl.classList.remove("visible");
				tooltipEl.classList.add("hidden");
			}
			currentTarget = null;
		};

		const displayTooltip = (target: HTMLElement) => {
			const text = target.getAttribute("data-tooltip");
			if (!text || !text.trim() || !tooltipEl) {
				hideTooltip();
				return;
			}

			tooltipEl.textContent = text;
			tooltipEl.classList.remove("hidden");

			const targetRect = target.getBoundingClientRect();
			const tipRect = tooltipEl.getBoundingClientRect();

			// Determina posição (preferência ou detecção inteligente de borda da tela)
			const posPref = target.getAttribute("data-tooltip-pos");
			let placement: "top" | "bottom" = "top";

			if (posPref === "bottom") {
				placement = "bottom";
			} else if (posPref === "top") {
				placement = "top";
			} else if (targetRect.top < 85 || targetRect.top - tipRect.height - 8 < 6) {
				placement = "bottom";
			} else {
				placement = "top";
			}

			let top = placement === "bottom"
				? targetRect.bottom + 6
				: targetRect.top - tipRect.height - 6;

			let left = targetRect.left + (targetRect.width - tipRect.width) / 2;

			// Viewport clamping
			const margin = 8;
			if (left < margin) {
				left = margin;
			} else if (left + tipRect.width > window.innerWidth - margin) {
				left = window.innerWidth - margin - tipRect.width;
			}

			if (top < margin) {
				top = margin;
			} else if (top + tipRect.height > window.innerHeight - margin) {
				top = window.innerHeight - margin - tipRect.height;
			}

			tooltipEl.style.top = `${Math.round(top)}px`;
			tooltipEl.style.left = `${Math.round(left)}px`;
			tooltipEl.setAttribute("data-placement", placement);

			requestAnimationFrame(() => {
				tooltipEl?.classList.add("visible");
			});
		};

		// Event Delegation em document para capturar qualquer elemento (inclusive dinâmicos)
		document.addEventListener("pointerover", (e) => {
			const target = (e.target as Element)?.closest?.<HTMLElement>("[data-tooltip], [title]");
			if (!target) return;

			// Intercepta e converte title nativo para data-tooltip para desativar o tooltip nativo feio do SO
			const titleAttr = target.getAttribute("title") || target.title;
			if (titleAttr) {
				target.setAttribute("data-tooltip", titleAttr);
				target.removeAttribute("title");
				target.title = "";
			}

			if (currentTarget === target) return;

			if (showTimer !== null) {
				window.clearTimeout(showTimer);
				showTimer = null;
			}

			currentTarget = target;
			const isAlreadyVisible = tooltipEl?.classList.contains("visible");
			const delay = isAlreadyVisible ? 40 : 120;

			showTimer = window.setTimeout(() => {
				if (currentTarget === target) {
					displayTooltip(target);
				}
			}, delay);
		});

		document.addEventListener("pointerout", (e) => {
			const related = e.relatedTarget as HTMLElement | null;
			if (currentTarget && (!related || !currentTarget.contains(related))) {
				hideTooltip();
			}
		});

		document.addEventListener("pointerdown", () => hideTooltip());
		window.addEventListener("scroll", () => hideTooltip(), true);
		window.addEventListener("blur", () => hideTooltip());
	}

	private setupAuthTabs(): void {
		const tabLogin = document.getElementById("tab-login");
		const tabRegister = document.getElementById("tab-register");
		const formLogin = document.getElementById("form-login");
		const formRegister = document.getElementById("form-register");
		const indicator = document.querySelector(".auth-tab-indicator") as HTMLElement | null;

		tabLogin?.addEventListener("click", () => {
			tabLogin.classList.add("active");
			tabRegister?.classList.remove("active");
			formLogin?.classList.remove("hidden");
			formRegister?.classList.add("hidden");
			if (indicator) indicator.classList.remove("on-register");
		});

		tabRegister?.addEventListener("click", () => {
			tabRegister.classList.add("active");
			tabLogin?.classList.remove("active");
			formRegister?.classList.remove("hidden");
			formLogin?.classList.add("hidden");
			if (indicator) indicator.classList.add("on-register");
			this.refreshIcons();
		});
	}

	private setupAuthForms(): void {
		const setupEye = (toggleId: string, inputId: string) => {
			const btn = document.getElementById(toggleId);
			const input = document.getElementById(inputId) as HTMLInputElement | null;
			btn?.addEventListener("click", () => {
				if (!input) return;
				const isText = input.type === "text";
				input.type = isText ? "password" : "text";
				const showIcon = btn.querySelector(".eye-icon-show") as HTMLElement | null;
				const hideIcon = btn.querySelector(".eye-icon-hide") as HTMLElement | null;
				if (showIcon) showIcon.style.display = isText ? "inline-block" : "none";
				if (hideIcon) hideIcon.style.display = isText ? "none" : "inline-block";
			});
		};

		setupEye("toggle-login-password", "login-password");
		setupEye("toggle-reg-password", "reg-password");

		// Login com Discord
		document.getElementById("btn-login-discord")?.addEventListener("click", async () => {
			const errorEl = document.getElementById("login-error");
			if (errorEl) errorEl.textContent = "";
			this.setAuthLoading("btn-login-discord", true);
			const res = await window.api.discordAuth("login");
			this.setAuthLoading("btn-login-discord", false);
			if (res.ok && res.token && res.user) {
				saveRememberSession(res.token, res.user, true);
				await this.showMainView();
			} else if (res.error) {
				if (errorEl) errorEl.textContent = res.error;
			}
		});

		document.getElementById("form-login")?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const username = (document.getElementById("login-username") as HTMLInputElement)?.value.trim();
			const password = (document.getElementById("login-password") as HTMLInputElement)?.value;
			const rememberMe = (document.getElementById("login-remember-me") as HTMLInputElement)?.checked ?? false;
			const errorEl = document.getElementById("login-error");
			// O aviso de convite pendente (roxo) dá lugar às mensagens de erro normais
			errorEl?.classList.remove("info");

			if (!username || !password) {
				if (errorEl) {
					errorEl.style.color = "";
					errorEl.style.background = "";
					errorEl.style.border = "";
					errorEl.textContent = "Preencha todos os campos.";
				}
				return;
			}

			this.setAuthLoading("btn-login", true);
			if (errorEl) {
				errorEl.style.color = "";
				errorEl.style.background = "";
				errorEl.style.border = "";
				errorEl.textContent = "";
			}

			const result = await login(username, password);
			this.setAuthLoading("btn-login", false);

			if (!result.ok || !result.user) {
				if (errorEl) {
					errorEl.style.color = "";
					errorEl.style.background = "";
					errorEl.style.border = "";
					errorEl.textContent = result.error ?? "Erro ao fazer login.";
				}
				return;
			}

			const token = getToken();
			if (token) {
				saveRememberSession(token, result.user, rememberMe);
			}

			await this.showMainView();
		});

		document.getElementById("form-register")?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const username = (document.getElementById("reg-username") as HTMLInputElement)?.value.trim();
			const password = (document.getElementById("reg-password") as HTMLInputElement)?.value;
			const confirm = (document.getElementById("reg-password-confirm") as HTMLInputElement)?.value;
			const errorEl = document.getElementById("register-error");

			if (!username || !password || !confirm) {
				if (errorEl) errorEl.textContent = "Preencha todos os campos.";
				return;
			}

			if (password !== confirm) {
				if (errorEl) errorEl.textContent = "As senhas não coincidem.";
				return;
			}

			if (password.length < 6) {
				if (errorEl) errorEl.textContent = "A senha precisa ter ao menos 6 caracteres.";
				return;
			}

			this.setAuthLoading("btn-register", true);
			if (errorEl) errorEl.textContent = "";

			const result = await register(username, password);

			if (!result.ok) {
				this.setAuthLoading("btn-register", false);
				if (errorEl) errorEl.textContent = result.error ?? "Erro ao registrar.";
				return;
			}

			const loginResult = await login(username, password);
			this.setAuthLoading("btn-register", false);

			if (!loginResult.ok) {
				if (errorEl) errorEl.textContent = "Conta criada! Faça login manualmente.";
				return;
			}

			await this.showMainView();
		});
	}

	private setAuthLoading(btnId: string, loading: boolean): void {
		const btn = document.getElementById(btnId) as HTMLButtonElement | null;
		if (!btn) return;
		const text = btn.querySelector(".btn-text") as HTMLElement | null;
		const spinner = btn.querySelector(".btn-spinner") as HTMLElement | null;
		btn.disabled = loading;
		if (text) text.style.opacity = loading ? "0" : "1";
		if (spinner) spinner.style.display = loading ? "inline-block" : "none";
	}

	private async showMainView(): Promise<void> {
		const viewLogin = document.getElementById("view-login");
		const viewMain = document.getElementById("view-main");

		if (viewLogin) viewLogin.classList.add("hidden");
		if (viewMain) viewMain.classList.remove("hidden");
		this.updateBetaFeatures();

		const user = getUser();
		if (user) {
			this.updateHeaderUserInfo();
			this.startSessionWatcher();
			void getProfile().then((res) => {
				if (res.ok && res.user) {
					updateUserSession(res.user);
					this.updateHeaderUserInfo();
					this.renderDiscordSettings();
				}
			});
		}

		if (user) {
			this.p2pManager = new P2PManager(user.id, {
				isPeerAllowed: (peerId) => {
					if (!this.currentRoom) return false;
					if (this.p2pManager?.getIsStreaming()) return true;
					const basePeerId = peerId.split(":web:")[0];
					const inActiveStreams = this.currentRoom.activeStreams?.some(
						(s) => s.userId === peerId || s.userId === basePeerId,
					);
					if (inActiveStreams) return true;
					// Permite também se for membro ou visitante da sala (a lista de streams pode estar atualizando)
					const inMembers = this.currentRoom.members?.some((m) => {
						const memberUser = this.onlineUsers.find((u) => u.username === m || u.id === m);
						return (
							m === peerId ||
							m === basePeerId ||
							memberUser?.id === peerId ||
							memberUser?.id === basePeerId
						);
					});
					const inGuests = this.currentRoom.guests?.some((g) => g.id === peerId || g.id === basePeerId);
					return inMembers || inGuests || false;
				},
				isExpectingRemoteStream: (peerId) => {
					if (!this.currentRoom) return false;
					const basePeerId = peerId.split(":web:")[0];
					return Boolean(
						this.currentRoom.activeStreams?.some((s) => s.userId === peerId || s.userId === basePeerId),
					);
				},
				onConnected: (peerId) => {
					console.log(`[App] P2P conectado com sucesso a ${peerId}`);
					if (this.p2pManager?.getIsStreaming()) {
						setStreamStatus(true, "AO VIVO");
						if (window.api) window.api.reportStreamShareState(true);
		this.syncDiscordPresence();
						document.getElementById("btn-start-stream")?.classList.add("hidden");
						document.getElementById("btn-stop-stream")?.classList.remove("hidden");
					} else {
						setStreamStatus(true, "Assistindo");
					}
				},
				onDisconnected: (peerId) => {
					console.log(`[App] P2P desconectado de ${peerId}`);
					const basePeerId = peerId.split(":web:")[0];
					this.remoteStreams.delete(peerId);
					if (basePeerId !== peerId) this.remoteStreams.delete(basePeerId);
					this.renderLiveStreamsGrid();
					// Se o usuário ainda estiver transmitindo na sala atual, agenda tentativa de reconexão limpa
					const stillStreaming = this.currentRoom?.activeStreams?.some(
						(s) => s.userId === peerId || s.userId === basePeerId,
					);
					if (this.remoteStreams.size === 0 && !this.p2pManager?.getIsStreaming()) {
						setStreamStatus(false, stillStreaming ? "Reconectando..." : "Desconectado");
					}
					if (stillStreaming && this.currentRoom && !this.p2pManager?.isConnecting(peerId, 12_000)) {
						console.log(`[App] Stream de ${peerId} ainda está ativa na sala. Agendando reconexão automática em 3s...`);
						setTimeout(() => {
							if (
								this.currentRoom?.activeStreams?.some((s) => s.userId === peerId || s.userId === basePeerId) &&
								!this.remoteStreams.has(peerId) &&
								!this.remoteStreams.has(basePeerId) &&
								!this.p2pManager?.isConnecting(peerId, 12_000)
							) {
								void this.p2pManager?.renegotiate(peerId, true);
							}
						}, 3000);
					}
				},
				onError: (err) => {
					console.error(`[App] P2P erro: ${err}`);
				},
				onRemoteStream: (stream, peerId) => {
					console.log(`[App] Stream remota recebida de ${peerId}: videoTracks=${stream.getVideoTracks().length}, audioTracks=${stream.getAudioTracks().length}`);
					if (!this.currentRoom) return;

					const basePeerId = peerId.split(":web:")[0];
					const activeStreamer = this.currentRoom.activeStreams?.find(
						(s) => s.userId === peerId || s.userId === basePeerId,
					);
					const onlineUser = this.onlineUsers.find((u) => u.id === peerId || u.id === basePeerId);
					const guest = this.currentRoom.guests?.find((g) => g.id === peerId || g.id === basePeerId);
					const isMember = this.currentRoom.members?.some((m) => {
						const memberUser = this.onlineUsers.find((u) => u.username === m || u.id === m);
						return (
							m === peerId ||
							m === basePeerId ||
							memberUser?.id === peerId ||
							memberUser?.id === basePeerId
						);
					});

					if (!activeStreamer && !isMember && !guest) {
						console.warn(`[App] Ignorando stream de ${peerId} pois não pertence à sala ativa (${this.currentRoom?.roomId}).`);
						this.p2pManager?.closePeer(peerId);
						return;
					}

					const username = activeStreamer?.username ?? onlineUser?.username ?? guest?.name ?? peerId;
					const canonicalId = activeStreamer?.userId ?? peerId;

					const existing = this.remoteStreams.get(canonicalId) ?? this.remoteStreams.get(peerId);
					let streamToUse: MediaStream;
					let tracksChanged = false;
					if (existing) {
						streamToUse = existing.stream;
						const desired = new Map<string, MediaStreamTrack>();
						for (const t of streamToUse.getTracks()) {
							if (t.readyState !== "ended") desired.set(t.kind, t);
						}
						for (const t of stream.getTracks()) {
							if (t.readyState !== "ended") desired.set(t.kind, t);
						}
						const desiredList = Array.from(desired.values());
						const currentList = streamToUse.getTracks();
						for (const t of desiredList) {
							if (!currentList.includes(t)) {
								streamToUse.addTrack(t);
								tracksChanged = true;
							}
						}
						for (const t of currentList) {
							if (!desiredList.includes(t)) {
								streamToUse.removeTrack(t);
								tracksChanged = true;
							}
						}
					} else {
						const liveTracks = stream.getTracks().filter((t) => t.readyState !== "ended");
						streamToUse = new MediaStream(liveTracks);
						tracksChanged = true;
					}
					this.remoteStreams.set(canonicalId, { stream: streamToUse, username });
					if (canonicalId !== peerId) {
						this.remoteStreams.delete(peerId);
					}

					// Se houver janela popout aberta, atualiza a stream do vídeo nela
					const popout = this.activePopouts.get(peerId);
					if (popout?.win && !popout.win.closed) {
						popout.stream = streamToUse;
						const popVideo = popout.win.document.querySelector("video");
						if (popVideo && popVideo.srcObject !== streamToUse) {
							popVideo.srcObject = streamToUse;
							popVideo.play().catch(() => {});
						}
					}

					if (tracksChanged || !document.getElementById(`stream-card-${canonicalId}`)) {
						this.renderLiveStreamsGrid();
					}
					this.streamsPoller?.trigger();
				},
				onSystemNotice: (notice) => {
					this.addSystemNotice(notice);
					this.showSystemNoticeToast(notice);
				},
				onChatMessage: (msg) => {
					this.chatManager.receiveP2PMessage(msg);
				},
				onChatTyping: (typing) => {
					this.chatManager.receiveP2PTyping(typing);
				},
			});
			this.chatManager.onBroadcastP2PMessage = (msg) => {
				this.p2pManager?.broadcastChatMessage(msg);
			};
			this.chatManager.onBroadcastP2PTyping = (typing) => {
				this.p2pManager?.broadcastChatTyping(typing);
			};
			this.chatManager.onOpenUserProfile = (chatUser, anchorEl) => {
				void this.openChatUserProfile(chatUser, anchorEl);
			};
			this.chatManager.onMentionReceived = (msg) => {
				const senderName = msg.sender?.nickname || msg.sender?.username || "Alguém";
				this.showSystemNoticeToast({
					id: `mention_${msg.id}`,
					type: "info",
					title: "Você foi mencionado no chat",
					message: `${senderName}: ${(msg.content || "[GIF]").slice(0, 80)}`,
					date: new Date().toISOString(),
				});
			};
			this.p2pManager.startSignaling();
		}

		if (!this.mainUiInitialized) {
			this.mainUiInitialized = true;
			this.setupMainUi();
		}

		this.roomsLoaded = false;
		this.usersLoaded = false;
		this.lastUsersRenderKey = "";

		await this.refreshSources();

		// Se os snapshots push do SSE não chegarem após 2.5s (ex.: modo offline), busca via HTTP
		setTimeout(async () => {
			if (!this.roomsLoaded) await this.refreshRooms();
			if (!this.friendsLoaded) await this.refreshFriends();
			if (!this.usersLoaded) await this.refreshUsersList();
		}, 2500);

		this.startPolling();
		this.mainViewReady = true;

		if (this.pendingInviteCode) {
			const code = this.pendingInviteCode;
			this.pendingInviteCode = null;
			await this.joinViaInviteLink(code);
		} else {
			this.maybeShowTutorialWelcome();
		}
	}

	/**
	 * Ao abrir o app o usuário ainda não está em nenhuma sala, mas o servidor pode listá-lo
	 * como membro de uma sala antiga (app fechado sem sair: crash, atualização, PC suspenso...).
	 * Como ele está online, o servidor nunca o remove sozinho: sai dessas salas aqui.
	 */
	private async leaveStaleRooms(): Promise<void> {
		// Não sai de salas automaticamente no boot. O usuário pode estar ativo no navegador ou em outro dispositivo.
	}

	/** Carrega versão e plataforma do app (badges do header e modo de captura do Linux) */
	private async loadAppInfo(): Promise<void> {
		try {
			const settings = await window.api?.getAppSettings?.();
			if (!settings) return;
			const versionStr = settings.version
				? (settings.version.startsWith("v") ? settings.version : `v${settings.version}`)
				: "v2.3.2";

			document.querySelectorAll<HTMLElement>(".app-version-badge, .app-version-text").forEach((badge) => {
				badge.textContent = versionStr;
			});

			const loginVersionEl = document.getElementById("login-app-version");
			if (loginVersionEl) {
				loginVersionEl.textContent = `Shiro Screen Share ${versionStr} — P2P`;
			}

			const aboutVersionEl = document.getElementById("about-app-version");
			if (aboutVersionEl) {
				aboutVersionEl.textContent = versionStr;
			}

			const toastVersionEl = document.getElementById("toast-update-version");
			if (toastVersionEl) {
				toastVersionEl.textContent = versionStr;
			}

			const mandatoryVersionEl = document.getElementById("mandatory-update-version");
			if (mandatoryVersionEl) {
				mandatoryVersionEl.textContent = versionStr;
			}
			this.isDev = !!settings.isDev;
			this.updateBetaFeatures();
			this.platformInfo = { platform: settings.platform ?? "win32", isWayland: !!settings.isWayland };
			document.documentElement.classList.toggle("platform-linux", settings.platform === "linux");
			document.documentElement.classList.toggle("is-wayland", !!settings.isWayland);
		} catch (err) {
			console.warn("[App] Não foi possível carregar as informações do app:", err);
		}
	}

	/**
	 * Linux Wayland: abre o seletor de tela/janela do sistema (portal) e captura a escolha.
	 * Cada chamada ao desktopCapturer abre esse seletor, por isso só acontece por ação do usuário.
	 * Retorna null se o usuário cancelar.
	 */
	private async pickSourceWithSystemPicker(): Promise<WindowSource | null> {
		if (!window.api?.getAvailableSources) return null;
		let sources: WindowSource[] = [];
		try {
			sources = await window.api.getAvailableSources();
		} catch (err) {
			console.warn("[App] Seletor de tela do sistema falhou:", err);
		}
		if (!sources.length) return null;

		const chosen = sources[0];
		const source: WindowSource = {
			...chosen,
			name: chosen.name || (chosen.sourceType === "screen" ? "Tela inteira" : "Janela escolhida"),
		};
		this.allSources = [source];
		this.leftSourcePicker?.setSources(this.allSources);
		this.mainSourcePicker?.setSources(this.allSources);
		this.leftSourcePicker?.setSelectedSource(source);
		this.mainSourcePicker?.setSelectedSource(source);
		await this.onSourceSelected(source);
		this.refreshIcons();
		return source;
	}

	/** Ao fechar o app (ex.: "Sair" na bandeja), sai da sala antes de o processo encerrar */
	private setupQuitCleanup(): void {
		window.api?.onAppBeforeQuit?.(async () => {
			try {
				if (this.currentRoom && isAuthenticated()) {
					const roomId = this.currentRoom.roomId;
					if (this.p2pManager?.getIsStreaming()) {
						await notifyRoomStream(roomId, "stop").catch(() => {});
					}
					await leaveRoom(roomId).catch(() => {});
					this.currentRoom = null;
				}
				this.p2pManager?.hangupAll();
			} finally {
				window.api?.appQuitReady?.();
			}
		});
	}

	/** Registra listeners da tela principal (executa uma única vez, mesmo após logout/login) */
	private setupMainUi(): void {
		// Cada setup roda isolado: um erro em um deles não pode impedir o registro dos
		// listeners dos seguintes (o que deixaria vários botões sem resposta)
		const setups: Array<[string, () => unknown]> = [
			["windowControls", () => setupWindowControls()],
			["refreshUsersButton", () => document.getElementById("btn-refresh-users")?.addEventListener("click", () => this.refreshUsersList())],
			["themeToggle", () => this.setupThemeToggle()],
			["shiroPromo", () => this.setupShiroPromo()],
			["profileSettings", () => this.setupProfileSettings()],
			["miniProfilePopover", () => this.setupMiniProfilePopover()],
			["panelTabs", () => this.setupPanelTabs()],
			["sidebarResizers", () => this.setupSidebarResizers()],
			["globalShortcuts", () => this.setupGlobalShortcuts()],
			["customRpcModal", () => this.setupCustomRpcModal()],
			["friendsSystem", () => this.setupFriendsSystem()],
			["roomSettingsModal", () => this.setupRoomSettingsModal()],
			["roomManageModal", () => this.setupRoomManageModal()],
			["joinByInviteModal", () => this.setupJoinByInviteModal()],
			["roomInvitesToast", () => this.setupRoomInvitesToast()],
			["friendRequestToast", () => this.setupFriendRequestToast()],
			["notificationsPopover", () => this.setupNotificationsPopover()],
			["createNoticeModal", () => this.setupCreateNoticeModal()],
			["systemNoticeToast", () => this.setupSystemNoticeToast()],
			["roomListeners", () => this.setupRoomListeners()],
			["sourcePicker", () => this.setupSourcePicker()],
			["subTabs", () => this.setupSubTabs()],
			["streamButtons", () => this.setupStreamButtons()],
			["popoverToggles", () => this.setupPopoverToggles()],
			["audioRadioListeners", () => this.setupAudioRadioListeners()],
			["qualityChangeListeners", () => this.setupQualityChangeListeners()],
			["customSelects", () => this.setupCustomSelects()],
			["appSettings", () => this.setupAppSettings()],
			["uiSounds", () => this.setupUiClickSounds()],
			["logout", () => this.setupLogout()],
			["streamDeckBridge", () => this.setupStreamDeckBridge()],
			["serverEvents", () => this.subscribeServerEvents()],
			["accountMenu", () => this.setupAccountMenu()],
			["inviteLinks", () => this.setupInviteLinks()],
			["tutorial", () => this.setupTutorial()],
			["controlsAutoHide", () => this.setupControlsAutoHide()],
			["fullscreenSync", () => this.setupFullscreenSync()],
		];
		for (const [name, setup] of setups) {
			try {
				const result = setup();
				if (result instanceof Promise) {
					result.catch((err) => console.error(`[App] Erro no setup "${name}":`, err));
				}
			} catch (err) {
				console.error(`[App] Erro no setup "${name}":`, err);
			}
		}

		this.audioVisualizer.mount("vu-canvas");
		this.refreshIcons();

		window.addEventListener("keydown", (e) => {
			if (e.key === "Escape") this.restoreGridMode();
		});

		window.addEventListener("beforeunload", () => {
			if (this.currentRoom) {
				const roomId = this.currentRoom.roomId;
				if (this.p2pManager?.getIsStreaming()) {
					notifyRoomStream(roomId, "stop").catch(() => {});
				}
				leaveRoom(roomId).catch(() => {});
			}
			this.p2pManager?.hangupAll();
		});
	}

	/**
	 * Inicia os pollings da API. Cada poller não se sobrepõe, faz backoff em falhas
	 * e desacelera com a janela oculta (bandeja/minimizada).
	 *
	 * Os intervalos abaixo são o modo "sem avisos". Quando o servidor confirma pelo SSE
	 * que envia avisos de mudança (evento "hello"), os pollings viram só uma rede de
	 * segurança lenta e os dados são buscados quando chega um aviso (rooms/users/friends-changed).
	 */
	private startPolling(): void {
		this.stopPolling();
		this.heartbeatPoller = new Poller(() => sendHeartbeat(), { intervalMs: POLL_INTERVALS.fallback.heartbeat, hiddenFactor: 1 });
		this.roomsPoller = new Poller(() => this.refreshRooms(), { intervalMs: POLL_INTERVALS.fallback.rooms });
		this.friendsPoller = new Poller(() => this.refreshFriends(), { intervalMs: POLL_INTERVALS.fallback.friends });
		this.usersPoller = new Poller(() => this.refreshUsersList(), { intervalMs: POLL_INTERVALS.fallback.users });
		// Consulta leve de quem está transmitindo na sala atual: frequente, para a transmissão aparecer rápido
		this.streamsPoller = new Poller(() => this.refreshRoomStreams(), { intervalMs: 5_000 });
		this.pollers = [
			this.streamsPoller,
			this.heartbeatPoller,
			this.roomsPoller,
			this.friendsPoller,
			this.usersPoller,
			// Fontes locais: escaneia janelas apenas se a aba estiver visível e a janela em foco
			new Poller(() => this.refreshSourcesIfActive(), { intervalMs: 30_000, hiddenFactor: 10 }),
		];
		if (this.serverSupportsEvents) this.applyPollIntervals(POLL_INTERVALS.withServerEvents);
		this.heartbeatPoller.start(true);
		for (const poller of this.pollers.slice(1)) poller.start();

		// Re-tenta conexões P2P pendentes usando os dados já carregados (sem chamar a API)
		this.autoConnectRetryInterval = setInterval(() => {
			if (this.currentRoom?.activeStreams?.length) this.autoConnectRoomStreams();
		}, 10_000);
	}

	private stopPolling(): void {
		for (const poller of this.pollers) poller.stop();
		this.pollers = [];
		this.heartbeatPoller = this.roomsPoller = this.friendsPoller = this.usersPoller = this.streamsPoller = null;

		for (const timer of this.serverEventTimers.values()) clearTimeout(timer);
		this.serverEventTimers.clear();

		if (this.autoConnectRetryInterval) {
			clearInterval(this.autoConnectRetryInterval);
			this.autoConnectRetryInterval = null;
		}
	}

	/**
	 * Reage aos avisos de mudança enviados pelo servidor via SSE.
	 * Registrado uma única vez, logo no setup da UI: o SSE abre no login e o "hello"
	 * costuma chegar antes de os pollers existirem, por isso o estado fica em serverSupportsEvents.
	 */
	private subscribeServerEvents(): void {
		if (!window.api?.onSseSignal) return;
		window.api.onSseSignal((event, data) => {
			switch (event) {
				case "hello": {
					if ((data as { events?: boolean } | null)?.events) {
						this.serverSupportsEvents = true;
						this.applyPollIntervals(POLL_INTERVALS.withServerEvents);
					}
					// Reconexão do SSE: o servidor já envia rooms:snapshot, friends:snapshot e users:online logo após o hello!
					break;
				}
				case "rooms:snapshot": {
					const rooms = (data as { rooms?: RoomInfo[] } | null)?.rooms;
					if (Array.isArray(rooms)) {
						this.handleRoomsSnapshot(rooms);
					}
					break;
				}
				case "room:update": {
					const room = (data as { room?: RoomInfo } | null)?.room;
					if (room) {
						this.handleRoomUpdate(room);
					}
					break;
				}
				case "room:deleted": {
					const roomId = (data as { roomId?: string } | null)?.roomId;
					if (roomId) {
						this.handleRoomDeleted(roomId);
					}
					break;
				}
				case "friends:snapshot":
				case "friends:update": {
					if (data && typeof data === "object") {
						this.handleFriendsSnapshot(data as any);
					}
					break;
				}
				case "users:online": {
					const users = (data as { users?: ShiroUser[] } | null)?.users;
					if (Array.isArray(users)) {
						this.handleOnlineUsers(users);
					}
					break;
				}
				case "presence:update": {
					if (data && typeof data === "object") {
						this.handlePresenceUpdate(data as any);
					}
					break;
				}
				case "rooms-changed":
				case "room-changed":
				case "friends-changed":
				case "users-changed":
					// Se o servidor suporta eventos SSE/push, os dados já chegam via snapshots/deltas (zero requisições GET)
					if (!this.serverSupportsEvents) {
						if (event.includes("room")) {
							this.scheduleServerRefresh("rooms-changed", this.roomsPoller);
							this.scheduleServerRefresh("streams-changed", this.streamsPoller);
						} else if (event === "friends-changed") {
							this.scheduleServerRefresh(event, this.friendsPoller);
						} else if (event === "users-changed") {
							this.scheduleServerRefresh(event, this.usersPoller);
						}
					}
					break;
			}
		});
	}

	private handleRoomsSnapshot(rooms: RoomInfo[]): void {
		this.rooms = rooms;
		this.roomsLoaded = true;
		const searchInput = document.getElementById("input-search-rooms") as HTMLInputElement | null;
		const query = searchInput?.value.toLowerCase() ?? "";
		this.renderRoomsList(query);

		if (this.currentRoom) {
			const updated = this.rooms.find((r) => r.roomId === this.currentRoom!.roomId);
			if (updated) {
				this.currentRoom = updated;
				this.renderLiveStreamsGrid();
				this.autoConnectRoomStreams();
				this.checkCanStartStream();
			}
		}
		this.updateCurrentRoomBanner();
	}

	private handleRoomUpdate(updatedRoom: RoomInfo): void {
		if (!updatedRoom || !updatedRoom.roomId) return;
		const idx = this.rooms.findIndex((r) => r.roomId === updatedRoom.roomId);
		if (idx >= 0) {
			this.rooms[idx] = updatedRoom;
		} else {
			this.rooms.unshift(updatedRoom);
		}
		this.roomsLoaded = true;
		const searchInput = document.getElementById("input-search-rooms") as HTMLInputElement | null;
		const query = searchInput?.value.toLowerCase() ?? "";
		this.renderRoomsList(query);

		if (this.currentRoom && this.currentRoom.roomId === updatedRoom.roomId) {
			this.currentRoom = updatedRoom;
			this.renderLiveStreamsGrid();
			this.autoConnectRoomStreams();
			this.checkCanStartStream();
		}
		this.updateCurrentRoomBanner();
	}

	private async handleRoomDeleted(roomId: string): Promise<void> {
		if (!roomId) return;
		this.rooms = this.rooms.filter((r) => r.roomId !== roomId);
		const searchInput = document.getElementById("input-search-rooms") as HTMLInputElement | null;
		const query = searchInput?.value.toLowerCase() ?? "";
		this.renderRoomsList(query);

		if (this.currentRoom && this.currentRoom.roomId === roomId) {
			if (this.p2pManager?.getIsStreaming()) {
				await this.stopStreaming();
			}
			this.p2pManager?.hangupAll();
			this.remoteStreams.clear();
			this.currentRoom = null;
			this.maximizedStreamId = null;
			this.chatManager?.leaveRoom();
			this.checkCanStartStream();
		}
		this.updateCurrentRoomBanner();
	}

	private handleFriendsSnapshot(data: { friends?: FriendInfo[]; friendRequests?: FriendRequest[]; roomInvites?: RoomInvite[] }): void {
		if (Array.isArray(data.friends)) this.friends = data.friends;
		if (Array.isArray(data.friendRequests)) this.friendRequests = data.friendRequests;
		if (Array.isArray(data.roomInvites)) this.roomInvites = data.roomInvites;
		this.friendsLoaded = true;
		this.renderFriendsUI();
	}

	private handleOnlineUsers(users: ShiroUser[]): void {
		if (!Array.isArray(users)) return;
		this.usersLoaded = true;
		this.onlineUsers = users;
		this.renderUsersList();
	}

	private handlePresenceUpdate(data: { userId?: string; username?: string; nickname?: string; avatar?: string; banner?: string; online?: boolean; lastSeen?: string | Date }): void {
		if (!data.userId) return;
		const idx = this.onlineUsers.findIndex((u) => u.id === data.userId || (data.username && u.username === data.username));
		if (data.online === false) {
			if (idx >= 0) this.onlineUsers.splice(idx, 1);
		} else {
			if (idx >= 0) {
				this.onlineUsers[idx] = { ...this.onlineUsers[idx], ...data } as ShiroUser;
			} else if (data.username) {
				this.onlineUsers.push({
					id: data.userId,
					username: data.username,
					nickname: data.nickname || data.username,
					avatar: data.avatar || null,
					banner: data.banner || null,
					lastSeen: data.lastSeen ? new Date(data.lastSeen).toISOString() : new Date().toISOString(),
				} as unknown as ShiroUser);
			}
		}
		this.renderUsersList();

		const fIdx = this.friends.findIndex((f) => f.id === data.userId || (data.username && f.username === data.username));
		if (fIdx >= 0) {
			this.friends[fIdx].isOnline = Boolean(data.online);
			if (data.lastSeen) this.friends[fIdx].lastSeen = new Date(data.lastSeen).toISOString();
			this.renderFriendsList();
		}
	}

	/**
	 * Agrupa avisos em sequência e espalha os clientes no tempo (jitter), para que um aviso
	 * enviado a todos não faça todo mundo chamar a API no mesmo milissegundo.
	 */
	private scheduleServerRefresh(key: string, poller: Poller | null): void {
		if (!poller || this.serverEventTimers.has(key)) return;
		const delay = 250 + Math.random() * 1000;
		this.serverEventTimers.set(
			key,
			setTimeout(() => {
				this.serverEventTimers.delete(key);
				poller.trigger();
			}, delay),
		);
	}

	private applyPollIntervals(intervals: PollIntervals): void {
		this.heartbeatPoller?.setIntervalMs(intervals.heartbeat);
		this.roomsPoller?.setIntervalMs(intervals.rooms);
		this.friendsPoller?.setIntervalMs(intervals.friends);
		this.usersPoller?.setIntervalMs(intervals.users);
		if (this.serverSupportsEvents) {
			this.streamsPoller?.setIntervalMs(600_000);
		}
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  TUTORIAL GUIADO
	// ------------------------------------------------------------------------------------------------------------------------------
	private tutorialSeenKey(): string | null {
		const user = getUser();
		return user ? `shiro_tutorial_seen_${user.id}` : null;
	}

	private markTutorialSeen(): void {
		const key = this.tutorialSeenKey();
		if (!key) return;
		try {
			localStorage.setItem(key, "1");
		} catch {}
	}

	/** No primeiro login desta conta neste PC, pergunta se o usuário quer fazer o tutorial */
	private maybeShowTutorialWelcome(): void {
		const key = this.tutorialSeenKey();
		if (!key) return;
		let seen = false;
		try {
			seen = localStorage.getItem(key) === "1";
		} catch {}
		if (seen || this.tutorial?.isActive()) return;
		document.getElementById("modal-tutorial-welcome")?.classList.remove("hidden");
	}

	private setupTutorial(): void {
		const modal = document.getElementById("modal-tutorial-welcome");
		const close = () => {
			modal?.classList.add("hidden");
			this.markTutorialSeen();
		};

		document.getElementById("btn-tutorial-welcome-skip")?.addEventListener("click", close);
		document.getElementById("btn-tutorial-welcome-start")?.addEventListener("click", () => {
			close();
			this.startTutorial();
		});
		// (startTutorial já leva o usuário para a aba Salas antes da primeira etapa)
		modal?.addEventListener("click", (e) => {
			if (e.target === modal) close();
		});
		document.getElementById("btn-start-tutorial")?.addEventListener("click", () => this.startTutorial());
	}

	private startTutorial(): void {
		this.tutorial?.stop(false);
		this.markTutorialSeen();

		const click = (id: string) => (document.getElementById(id) as HTMLElement | null)?.click();

		// O tour começa no lugar certo: sai da transmissão maximizada, fecha popovers e abre a aba Salas
		if (this.maximizedStreamId) this.restoreGridMode();
		document.getElementById("settings-popover")?.classList.add("hidden");
		document.getElementById("audio-popover")?.classList.add("hidden");
		const expandSidebar = () => {
			if (document.querySelector(".main-content.sidebar-collapsed")) click("btn-toggle-sidebar");
		};
		const isHidden = (id: string) => document.getElementById(id)?.classList.contains("hidden") ?? true;
		const openPopover = (popoverId: string, toggleId: string) => {
			if (isHidden(popoverId)) click(toggleId);
		};
		const closePopover = (popoverId: string, closeId: string) => {
			if (!isHidden(popoverId)) click(closeId);
		};
		const selectedSource = () =>
			this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource() ?? null;

		const steps: TourStep[] = [
			{
				title: "Entre ou Crie uma Sala",
				text: `Toda transmissão acontece dentro de uma sala. Clique em <b>Criar</b> para iniciar uma sala sua, use <b>ID</b> para entrar pelo código de sala, ou selecione qualquer sala da lista.`,
				target: () => document.querySelector(".rooms-only-tabs") ?? document.querySelector(".rooms-header-actions"),
				onEnter: () => expandSidebar(),
				completeWhen: () => !!this.currentRoom,
				waitingHint: "Crie ou entre em uma sala para continuar o tour",
			},
			{
				title: "Código de Convite Direto (INV)",
				text: `No card da sua sala conectada, você tem o botão de <b>Link de Convite</b> (🔗) e o <b>Código de Convite Direto</b> (<code>INV-XXXXXX</code>). Compartilhe esse código para que amigos e visitantes entrem direto sem precisar da senha de 8 dígitos!`,
				target: () => document.getElementById("current-room-banner"),
			},
			{
				title: "Painel Social: Amigos e Participantes",
				text: `No menu lateral direito, veja quem está conectado <b>Na Sala</b> e use a aba <b>Amigos</b> para ver quem está online, adicionar amigos e convidá-los para sua sala com apenas 1 clique!`,
				target: () => document.querySelector(".right-panel-tabs") ?? document.getElementById("panel-tab-friends"),
			},
			{
				title: "Ajuste a qualidade e preset",
				text: `Escolha um <b>preset</b> pronto ou ajuste <b>resolução</b> (1080p/720p), <b>FPS</b> (60/30) e <b>bitrate</b>. O <b>Padrão</b> (1080p a 60 FPS) é perfeito para a maioria dos casos.`,
				target: () => document.getElementById("settings-popover"),
				onEnter: () => openPopover("settings-popover", "btn-toggle-settings"),
				onExit: () => closePopover("settings-popover", "btn-close-settings"),
			},
			{
				title: "Escolha o modo de áudio",
				text: `<b>Áudio do Processo</b>: captura somente o som da janela escolhida (jogos, navegadores).<br>
					<b>Áudio do Sistema</b>: todo o som do computador.<br>
					<b>Desativado</b>: transmite apenas o vídeo.`,
				target: () => document.getElementById("audio-popover"),
				onEnter: () => openPopover("audio-popover", "btn-toggle-audio"),
				onExit: () => closePopover("audio-popover", "btn-close-audio"),
			},
			{
				title: "Selecione e Transmita em 1 Clique",
				text: `Clique no botão roxo <b>Transmitir Tela</b> para abrir o seletor. Basta clicar na janela ou tela desejada e a transmissão começa <b>imediatamente</b>!`,
				target: () => document.getElementById("btn-start-stream"),
				completeWhen: () => !!this.p2pManager?.getIsStreaming(),
				waitingHint: "Clique em Transmitir Tela e selecione sua janela ou tela",
			},
			{
				title: "Você está ao vivo! 🎉",
				text: `Precisa mudar de janela sem derrubar a live? Clique em <b>Trocar Fonte</b> e selecione outra fonte com 1 clique! Para encerrar, clique em <b>Encerrar Transmissão</b>.`,
				target: () => document.getElementById("btn-stop-stream"),
				nextLabel: "Concluir",
			},
		];

		this.tutorial = new GuidedTour(steps, {
			onFinish: () => {
				this.tutorial = null;
			},
		});
		this.tutorial.start();
	}

	/**
	 * Na transmissão maximizada, a pílula de controles some (desliza para baixo) quando o
	 * mouse está longe dela ou a janela perde o foco, e volta ao aproximar o mouse do rodapé.
	 */
	private setupControlsAutoHide(): void {
		const section = document.querySelector<HTMLElement>(".right-section");
		const bar = document.querySelector<HTMLElement>(".bottom-controls-bar");
		if (!section || !bar) return;

		const REVEAL_DISTANCE_PX = 160; // distância do rodapé que revela a pílula
		const HIDE_DELAY_MS = 700;
		let hideTimer: ReturnType<typeof setTimeout> | null = null;

		const isMaximized = () => section.classList.contains("maximized-active");
		const popoverOpen = () =>
			["settings-popover", "audio-popover"].some((id) => !document.getElementById(id)?.classList.contains("hidden"));

		const show = () => {
			if (hideTimer) clearTimeout(hideTimer);
			hideTimer = null;
			bar.classList.remove("controls-hidden");
		};
		const scheduleHide = (delay = HIDE_DELAY_MS) => {
			if (hideTimer) clearTimeout(hideTimer);
			hideTimer = setTimeout(() => {
				hideTimer = null;
				// Não esconde com um popover aberto nem com o mouse em cima da pílula
				if (isMaximized() && !popoverOpen() && !bar.matches(":hover")) {
					bar.classList.add("controls-hidden");
				}
			}, delay);
		};

		section.addEventListener("mousemove", (e) => {
			if (!isMaximized()) return;
			const nearBottom = section.getBoundingClientRect().bottom - e.clientY <= REVEAL_DISTANCE_PX;
			if (nearBottom) show();
			else if (!hideTimer) scheduleHide();
		});
		section.addEventListener("mouseleave", () => {
			if (isMaximized()) scheduleHide(300);
		});
		window.addEventListener("blur", () => {
			if (isMaximized()) scheduleHide(0);
		});
		document.addEventListener("visibilitychange", () => {
			if (document.hidden && isMaximized()) scheduleHide(0);
		});

		// Ao maximizar, mostra a pílula por um instante e depois recolhe; ao restaurar, volta ao normal.
		// Só reage à transição: o grid reaplica a mesma classe várias vezes ao re-renderizar.
		let wasMaximized = isMaximized();
		new MutationObserver(() => {
			const maximized = isMaximized();
			if (maximized === wasMaximized) return;
			wasMaximized = maximized;
			show();
			if (maximized) scheduleHide(2500);
		}).observe(section, { attributes: true, attributeFilter: ["class"] });
	}

	private setupPanelTabs(): void {
		const tabRooms = document.getElementById("panel-tab-rooms");
		const tabSources = document.getElementById("panel-tab-sources");
		const tabFriends = document.getElementById("panel-tab-friends");
		const tabUsers = document.getElementById("panel-tab-users");
		const tabChat = document.getElementById("panel-tab-chat");
		const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
		const btnToggleRightSidebar = document.getElementById("btn-toggle-right-sidebar");

		const panelRooms = document.getElementById("panel-rooms");
		const panelSources = document.getElementById("panel-sources");
		const panelFriends = document.getElementById("panel-friends");
		const panelUsers = document.getElementById("panel-users");
		const panelChat = document.getElementById("panel-chat");

		// Abas da Sidebar Esquerda: Salas e Fontes
		const activateLeft = (activeTab: HTMLElement | null, activePanel: HTMLElement | null) => {
			[tabRooms, tabSources].forEach((t) => t?.classList.remove("active"));
			[panelRooms, panelSources].forEach((p) => p?.classList.add("hidden"));

			activeTab?.classList.add("active");
			activePanel?.classList.remove("hidden");
			this.refreshIcons();
		};

		// Abas da Sidebar Direita: Amigos, Na Sala e Chat
		const activateRight = (activeTab: HTMLElement | null, activePanel: HTMLElement | null) => {
			[tabFriends, tabUsers, tabChat].forEach((t) => t?.classList.remove("active"));
			[panelFriends, panelUsers, panelChat].forEach((p) => p?.classList.add("hidden"));

			activeTab?.classList.add("active");
			activePanel?.classList.remove("hidden");
			this.chatManager.setTabActive(activeTab === tabChat);
			this.refreshIcons();
		};

		tabRooms?.addEventListener("click", () => activateLeft(tabRooms, panelRooms));
		tabSources?.addEventListener("click", () => {
			if (!this.currentRoom) return;
			activateLeft(tabSources, panelSources);
			this.refreshSources();
		});
		tabFriends?.addEventListener("click", () => {
			activateRight(tabFriends, panelFriends);
			if (this.friends.length === 0 && !this.serverSupportsEvents) {
				this.refreshFriends();
			}
		});
		tabUsers?.addEventListener("click", () => {
			if (!this.currentRoom) return;
			activateRight(tabUsers, panelUsers);
		});
		tabChat?.addEventListener("click", () => {
			if (!this.currentRoom) return;
			activateRight(tabChat, panelChat);
		});

		const toggleLeftSidebar = () => {
			const mainContent = document.querySelector(".main-content");
			mainContent?.classList.toggle("sidebar-collapsed");
			this.refreshIcons();
		};

		const toggleRightSidebar = () => {
			const mainContent = document.querySelector(".main-content");
			mainContent?.classList.toggle("right-sidebar-collapsed");
			this.refreshIcons();
		};

		btnToggleSidebar?.addEventListener("click", toggleLeftSidebar);
		document.getElementById("btn-expand-sidebar-floating")?.addEventListener("click", toggleLeftSidebar);
		btnToggleRightSidebar?.addEventListener("click", toggleRightSidebar);
		document.getElementById("btn-expand-right-sidebar-floating")?.addEventListener("click", toggleRightSidebar);
	}
	/**
	 * Gerencia o redimensionamento das sidebars esquerda e direita arrastando as bordas.
	 * Ambas têm limites mínimos garantidos (310px para esquerda, 270px para direita)
	 * e salvam a preferência do usuário no localStorage.
	 */
	private setupSidebarResizers(): void {
		const resizerLeft = document.getElementById("resizer-left");
		const resizerRight = document.getElementById("resizer-right");

		const MIN_LEFT = 340;
		const MIN_RIGHT = 320;

		// Carrega larguras salvas do localStorage
		const savedLeft = parseInt(localStorage.getItem("shiro_left_sidebar_width") || "", 10);
		if (!isNaN(savedLeft) && savedLeft >= MIN_LEFT) {
			document.documentElement.style.setProperty("--left-sidebar-width", `${savedLeft}px`);
		}
		const savedRight = parseInt(localStorage.getItem("shiro_right_sidebar_width") || "", 10);
		if (!isNaN(savedRight) && savedRight >= MIN_RIGHT) {
			document.documentElement.style.setProperty("--right-sidebar-width", `${savedRight}px`);
		}

		// Redimensionamento da Sidebar Esquerda
		if (resizerLeft) {
			resizerLeft.addEventListener("mousedown", (e) => {
				e.preventDefault();
				document.body.classList.add("is-resizing-sidebars");
				resizerLeft.classList.add("is-resizing");
				document.body.style.cursor = "col-resize";
				document.body.style.userSelect = "none";

				const onMouseMove = (moveEvent: MouseEvent) => {
					const maxLeft = Math.min(650, Math.floor(window.innerWidth * 0.45));
					const newWidth = Math.max(MIN_LEFT, Math.min(moveEvent.clientX, maxLeft));
					document.documentElement.style.setProperty("--left-sidebar-width", `${newWidth}px`);
				};

				const onMouseUp = () => {
					document.body.classList.remove("is-resizing-sidebars");
					resizerLeft.classList.remove("is-resizing");
					document.body.style.cursor = "";
					document.body.style.userSelect = "";
					window.removeEventListener("mousemove", onMouseMove);
					window.removeEventListener("mouseup", onMouseUp);
					window.removeEventListener("blur", onMouseUp);

					const currentVal = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--left-sidebar-width"), 10);
					if (!isNaN(currentVal)) {
						localStorage.setItem("shiro_left_sidebar_width", String(currentVal));
					}
				};

				window.addEventListener("mousemove", onMouseMove);
				window.addEventListener("mouseup", onMouseUp);
				window.addEventListener("blur", onMouseUp);
				document.addEventListener("mouseup", onMouseUp);
			});

			// Duplo-clique reseta para o tamanho padrão mínimo
			resizerLeft.addEventListener("dblclick", () => {
				document.documentElement.style.setProperty("--left-sidebar-width", `${MIN_LEFT}px`);
				localStorage.setItem("shiro_left_sidebar_width", String(MIN_LEFT));
			});
		}

		// Redimensionamento da Sidebar Direita
		if (resizerRight) {
			resizerRight.addEventListener("mousedown", (e) => {
				e.preventDefault();
				document.body.classList.add("is-resizing-sidebars");
				resizerRight.classList.add("is-resizing");
				document.body.style.cursor = "col-resize";
				document.body.style.userSelect = "none";

				const onMouseMove = (moveEvent: MouseEvent) => {
					const maxRight = Math.min(650, Math.floor(window.innerWidth * 0.45));
					const newWidth = Math.max(MIN_RIGHT, Math.min(window.innerWidth - moveEvent.clientX, maxRight));
					document.documentElement.style.setProperty("--right-sidebar-width", `${newWidth}px`);
				};

				const onMouseUp = () => {
					document.body.classList.remove("is-resizing-sidebars");
					resizerRight.classList.remove("is-resizing");
					document.body.style.cursor = "";
					document.body.style.userSelect = "";
					window.removeEventListener("mousemove", onMouseMove);
					window.removeEventListener("mouseup", onMouseUp);
					window.removeEventListener("blur", onMouseUp);

					const currentVal = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--right-sidebar-width"), 10);
					if (!isNaN(currentVal)) {
						localStorage.setItem("shiro_right_sidebar_width", String(currentVal));
					}
				};

				window.addEventListener("mousemove", onMouseMove);
				window.addEventListener("mouseup", onMouseUp);
				window.addEventListener("blur", onMouseUp);
				document.addEventListener("mouseup", onMouseUp);
			});

			// Duplo-clique reseta para o tamanho padrão mínimo
			resizerRight.addEventListener("dblclick", () => {
				document.documentElement.style.setProperty("--right-sidebar-width", `${MIN_RIGHT}px`);
				localStorage.setItem("shiro_right_sidebar_width", String(MIN_RIGHT));
			});
		}
	}


	// ------------------------------------------------------------------------------------------------------------------------------
	//  ROOMS, MODALS & SEARCH
	// ------------------------------------------------------------------------------------------------------------------------------
	private setupRoomListeners(): void {
		// Abrir modal de criação de sala
		document.getElementById("btn-open-create-room")?.addEventListener("click", () => {
			const modal = document.getElementById("modal-create-room");
			if (modal) modal.classList.remove("hidden");
			const nameInput = document.getElementById("create-room-name") as HTMLInputElement | null;
			const idInput = document.getElementById("create-room-id") as HTMLInputElement | null;
			const passInput = document.getElementById("create-room-password") as HTMLInputElement | null;
			const err = document.getElementById("create-room-error");
			if (nameInput) nameInput.value = "";
			if (idInput) idInput.value = "";
			if (passInput) passInput.value = "";
			if (err) err.textContent = "";
			nameInput?.focus();
			this.refreshIcons();
		});

		const closeCreateModal = () => {
			document.getElementById("modal-create-room")?.classList.add("hidden");
			const nameInput = document.getElementById("create-room-name") as HTMLInputElement | null;
			const idInput = document.getElementById("create-room-id") as HTMLInputElement | null;
			const passInput = document.getElementById("create-room-password") as HTMLInputElement | null;
			const err = document.getElementById("create-room-error");
			if (nameInput) nameInput.value = "";
			if (idInput) idInput.value = "";
			if (passInput) passInput.value = "";
			if (err) err.textContent = "";
		};
		document.getElementById("btn-close-create-room")?.addEventListener("click", closeCreateModal);
		document.getElementById("btn-cancel-create-room")?.addEventListener("click", closeCreateModal);

		// Botão Gerar Senha (8 dígitos numéricos aleatórios)
		document.getElementById("btn-generate-password")?.addEventListener("click", () => {
			const randomPass = Math.floor(10000000 + Math.random() * 90000000).toString();
			const passInput = document.getElementById("create-room-password") as HTMLInputElement | null;
			if (passInput) passInput.value = randomPass;
		});

		// Submeter formulário de criar sala
		document.getElementById("form-create-room")?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const form = e.currentTarget as HTMLFormElement;
			const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
			if (submitBtn?.disabled) return;

			const name = (document.getElementById("create-room-name") as HTMLInputElement)?.value.trim();
			const customId = (document.getElementById("create-room-id") as HTMLInputElement)?.value.trim();
			const password = (document.getElementById("create-room-password") as HTMLInputElement)?.value.trim();
			const errorEl = document.getElementById("create-room-error");

			if (!name) {
				if (errorEl) errorEl.textContent = "Digite o nome da sala.";
				return;
			}

			if (password && !/^\d{8}$/.test(password)) {
				if (errorEl) errorEl.textContent = "A senha deve conter exatamente 8 dígitos numéricos.";
				return;
			}

			if (submitBtn) {
				submitBtn.disabled = true;
				submitBtn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> <span>Criando Sala...</span>`;
				this.refreshIcons();
			}

			if (errorEl) errorEl.textContent = "";
			try {
				const res = await createRoom({ name, roomId: customId || undefined, password: password || undefined });

				if (!res.ok || !res.room) {
					if (errorEl) errorEl.textContent = res.error ?? "Erro ao criar sala.";
					if (submitBtn) {
						submitBtn.disabled = false;
						submitBtn.innerHTML = `<span>Criar Sala</span>`;
					}
					return;
				}

				closeCreateModal();
				await this.onRoomSelected(res.room);
				await this.refreshRooms();
			} catch (err: any) {
				if (errorEl) errorEl.textContent = err?.message || "Erro ao criar sala.";
			} finally {
				if (submitBtn) {
					submitBtn.disabled = false;
					submitBtn.innerHTML = `<span>Criar Sala</span>`;
				}
			}
		});

		// Abrir modal de Buscar / Entrar em Sala por ID
		document.getElementById("btn-open-join-by-id")?.addEventListener("click", () => {
			const modal = document.getElementById("modal-join-by-id");
			if (modal) modal.classList.remove("hidden");

			const tabId = document.getElementById("tab-join-mode-id");
			const tabInvite = document.getElementById("tab-join-mode-invite");
			const formId = document.getElementById("form-join-by-id");
			const formInvite = document.getElementById("form-join-by-invite-code");
			const indicator = document.getElementById("join-tab-indicator");

			tabId?.classList.add("active");
			tabInvite?.classList.remove("active");
			indicator?.classList.remove("on-register");
			formId?.classList.remove("hidden");
			formInvite?.classList.add("hidden");

			const idInput = document.getElementById("join-by-id-room-id") as HTMLInputElement | null;
			const passInput = document.getElementById("join-by-id-password") as HTMLInputElement | null;
			const inviteInput = document.getElementById("join-invite-code-input") as HTMLInputElement | null;
			const err1 = document.getElementById("join-by-id-error");
			const err2 = document.getElementById("join-by-invite-error");
			if (idInput) idInput.value = "";
			if (passInput) passInput.value = "";
			if (inviteInput) inviteInput.value = "";
			if (err1) err1.textContent = "";
			if (err2) err2.textContent = "";

			idInput?.focus();
			this.refreshIcons();
		});

		const closeJoinByIdModal = () => {
			document.getElementById("modal-join-by-id")?.classList.add("hidden");
			const idInput = document.getElementById("join-by-id-room-id") as HTMLInputElement | null;
			const passInput = document.getElementById("join-by-id-password") as HTMLInputElement | null;
			const inviteInput = document.getElementById("join-invite-code-input") as HTMLInputElement | null;
			const err1 = document.getElementById("join-by-id-error");
			const err2 = document.getElementById("join-by-invite-error");
			if (idInput) idInput.value = "";
			if (passInput) passInput.value = "";
			if (inviteInput) inviteInput.value = "";
			if (err1) err1.textContent = "";
			if (err2) err2.textContent = "";
		};
		document.getElementById("btn-close-join-by-id")?.addEventListener("click", closeJoinByIdModal);
		document.getElementById("btn-cancel-join-by-id")?.addEventListener("click", closeJoinByIdModal);

		// Submeter formulário de Entrar por ID (pública ou privada)
		document.getElementById("form-join-by-id")?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const roomId = (document.getElementById("join-by-id-room-id") as HTMLInputElement)?.value.trim();
			const password = (document.getElementById("join-by-id-password") as HTMLInputElement)?.value.trim();
			const errorEl = document.getElementById("join-by-id-error");

			if (!roomId) {
				if (errorEl) errorEl.textContent = "Digite o ID da sala.";
				return;
			}

			if (errorEl) errorEl.textContent = "";
			const res = await joinRoom(roomId, password || undefined);

			if (!res.ok || !res.room) {
				if (errorEl) errorEl.textContent = res.error ?? "Não foi possível entrar na sala.";
				return;
			}

			closeJoinByIdModal();
			await this.onRoomSelected(res.room);
		});

		// Fechar/Cancelar modal de senha para entrar
		const closeJoinModal = () => {
			document.getElementById("modal-join-room-password")?.classList.add("hidden");
			const passInput = document.getElementById("join-room-password") as HTMLInputElement | null;
			const err = document.getElementById("join-room-error");
			if (passInput) passInput.value = "";
			if (err) err.textContent = "";
			this.targetJoinRoomId = null;
		};
		document.getElementById("btn-close-join-room")?.addEventListener("click", closeJoinModal);
		document.getElementById("btn-cancel-join-room")?.addEventListener("click", closeJoinModal);

		// Submeter formulário de senha para entrar na sala privada
		document.getElementById("form-join-room-password")?.addEventListener("submit", async (e) => {
			e.preventDefault();
			if (!this.targetJoinRoomId) return;

			const password = (document.getElementById("join-room-password") as HTMLInputElement)?.value.trim();
			const errorEl = document.getElementById("join-room-error");

			if (!password || !/^\d{8}$/.test(password)) {
				if (errorEl) errorEl.textContent = "Digite a senha de exatamente 8 dígitos.";
				return;
			}

			if (errorEl) errorEl.textContent = "";
			const res = await joinRoom(this.targetJoinRoomId, password);

			if (!res.ok || !res.room) {
				if (errorEl) errorEl.textContent = res.error ?? "Senha incorreta.";
				return;
			}

			closeJoinModal();
			await this.onRoomSelected(res.room);
		});

		// Lupa de busca em tempo real na lista de salas
		document.getElementById("input-search-rooms")?.addEventListener("input", (e) => {
			const query = (e.target as HTMLInputElement).value.toLowerCase();
			this.renderRoomsList(query);
		});

		// Botão de atualizar salas
		document.getElementById("btn-refresh-rooms")?.addEventListener("click", () => this.refreshRooms());

		// Botão de voltar ao grid quando maximizado
		document.getElementById("btn-back-to-grid")?.addEventListener("click", () => this.restoreGridMode());

		// Botão de sair da sala atual
		document.getElementById("btn-leave-current-room")?.addEventListener("click", async () => {
			if (!this.currentRoom) return;
			const roomId = this.currentRoom.roomId;
			if (this.p2pManager?.getIsStreaming()) {
				await this.stopStreaming();
			}
			await leaveRoom(roomId);
			this.p2pManager?.hangupAll();
			this.remoteStreams.clear();
			this.currentRoom = null;
			this.maximizedStreamId = null;

			// Atualiza banner, header e estado do botão de transmissão
			this.updateCurrentRoomBanner();
			this.checkCanStartStream();

			// Volta para Amigos no painel direito se estava na aba de Membros da Sala
			const tabFriends = document.getElementById("panel-tab-friends");
			const panelFriends = document.getElementById("panel-friends");
			const tabUsers = document.getElementById("panel-tab-users");
			const panelUsers = document.getElementById("panel-users");

			tabUsers?.classList.remove("active");
			tabUsers?.classList.add("hidden");
			panelUsers?.classList.add("hidden");
			tabFriends?.classList.add("active");
			panelFriends?.classList.remove("hidden");

			await this.refreshRooms();
			this.renderLiveStreamsGrid();
		});

		// Botão de copiar ID da sala ativa
		document.getElementById("btn-copy-current-room-id")?.addEventListener("click", () => {
			if (!this.currentRoom) return;
			navigator.clipboard.writeText(this.currentRoom.roomId);
			const btn = document.getElementById("btn-copy-current-room-id");
			if (btn) {
				btn.classList.add("copied");
				btn.innerHTML = `<i data-lucide="check"></i>`;
				this.refreshIcons();
				setTimeout(() => {
					btn.classList.remove("copied");
					btn.innerHTML = `<i data-lucide="copy"></i>`;
					this.refreshIcons();
				}, 1500);
			}
		});

		// Botão de copiar Código de Convite da sala ativa (Apenas dono da sala)
		document.getElementById("btn-copy-invite-code")?.addEventListener("click", () => {
			const user = getUser();
			const isOwner = !!(user && this.currentRoom && (this.currentRoom.ownerId === user.id || this.currentRoom.createdBy === user.username));
			if (!isOwner || !this.currentRoom?.inviteCode) return;
			navigator.clipboard.writeText(this.currentRoom.inviteCode);
			const btn = document.getElementById("btn-copy-invite-code");
			if (btn) {
				btn.classList.add("copied");
				btn.innerHTML = `<i data-lucide="check"></i>`;
				this.refreshIcons();
				setTimeout(() => {
					btn.classList.remove("copied");
					btn.innerHTML = `<i data-lucide="key-round"></i>`;
					this.refreshIcons();
				}, 1500);
			}
		});
	}

	private getRoomMembersCount(room?: any): number {
		if (!room) return 1;
		const isCurrent = this.currentRoom?.roomId === room.roomId || (this.currentRoom && (this.currentRoom.id === room.id || this.currentRoom.id === room.roomId || this.currentRoom.roomId === room.id));
		// Visitantes do navegador contam como pessoas na sala
		const count = this.getRoomUsersCount(room) + (Array.isArray(room.guests) ? room.guests.length : 0);
		return isCurrent ? Math.max(1, count) : count;
	}

	private getRoomUsersCount(room: any): number {

		if (Array.isArray(room.members)) {
			// O servidor pode ter membros duplicados (entradas simultâneas antigas): conta cada um uma vez
			const uniqueMembers = Array.from(
				new Map((room.members as any[]).map((m) => [typeof m === "string" ? m : m?.id || m?.userId || m?.username, m])).values(),
			);
			if (this.onlineUsers && this.onlineUsers.length > 0) {
				const activeMembers = uniqueMembers.filter((m: any) => {
					const id = typeof m === "string" ? m : m?.id || m?.userId;
					const name = typeof m === "string" ? m : m?.username || m?.name;
					return this.onlineUsers.some((u) => u.id === id || u.username === name);
				});
				if (activeMembers.length > 0) return activeMembers.length;
			}
			return uniqueMembers.length;
		}

		if (Array.isArray(room.users)) {
			if (this.onlineUsers && this.onlineUsers.length > 0) {
				const activeUsers = room.users.filter((u: any) => {
					const id = typeof u === "string" ? u : u?.id || u?.userId;
					const name = typeof u === "string" ? u : u?.username || u?.name;
					return this.onlineUsers.some((ou) => ou.id === id || ou.username === name);
				});
				if (activeUsers.length > 0) return activeUsers.length;
			}
			return room.users.length;
		}

		if (typeof room.membersCount === "number" && !isNaN(room.membersCount)) return room.membersCount;
		if (typeof room.memberCount === "number" && !isNaN(room.memberCount)) return room.memberCount;
		if (typeof room.members === "number" && !isNaN(room.members)) return room.members;
		return 1;
	}

	private updateCurrentRoomBanner(): void {
		const tabUsers = document.getElementById("panel-tab-users");
		const panelUsers = document.getElementById("panel-users");
		const tabFriends = document.getElementById("panel-tab-friends");
		const panelFriends = document.getElementById("panel-friends");
		const tabChat = document.getElementById("panel-tab-chat");
		const panelChat = document.getElementById("panel-chat");

		const rightPanelTabs = document.querySelector(".right-panel-tabs");
		if (this.currentRoom) {
			tabUsers?.classList.remove("hidden");
			tabChat?.classList.remove("hidden");
			rightPanelTabs?.classList.remove("single-tab");
		} else {
			tabUsers?.classList.add("hidden");
			tabChat?.classList.add("hidden");
			rightPanelTabs?.classList.add("single-tab");
			if (tabUsers?.classList.contains("active") || tabChat?.classList.contains("active")) {
				tabUsers?.classList.remove("active");
				tabChat?.classList.remove("active");
				panelUsers?.classList.add("hidden");
				panelChat?.classList.add("hidden");
				tabFriends?.classList.add("active");
				panelFriends?.classList.remove("hidden");
				this.chatManager.setTabActive(false);
			}
			this.chatManager.leaveRoom();
		}

		// Toda troca de sala passa por aqui: mantém o painel de membros filtrado pela sala atual
		this.renderUsersList();

		const banner = document.getElementById("current-room-banner");
		const headerPill = document.getElementById("header-room-pill");
		const headerRoomName = document.getElementById("header-room-name-text");
		const headerRoomIcon = document.getElementById("header-room-icon");

		if (!this.currentRoom) {
			banner?.classList.add("hidden");
			headerPill?.classList.add("hidden");
			this.syncDiscordPresence();
			return;
		}

		this.syncDiscordPresence();

		if (banner) {
			banner.classList.remove("hidden");
			if (this.currentRoom.isPrivate) {
				banner.classList.add("is-private");
			} else {
				banner.classList.remove("is-private");
			}

			const badgeEl = document.getElementById("current-room-type-badge");
			if (badgeEl) {
				if (this.currentRoom.roomId === "GERAL") {
					badgeEl.className = "badge badge-global";
					badgeEl.innerHTML = `<i data-lucide="globe" class="badge-icon"></i> <span id="current-room-type-text">SALA GLOBAL</span>`;
				} else if (this.currentRoom.isPrivate) {
					badgeEl.className = "badge badge-private";
					badgeEl.innerHTML = `<i data-lucide="lock" class="badge-icon"></i> <span id="current-room-type-text">SALA PRIVADA</span>`;
				} else {
					badgeEl.className = "badge badge-public";
					badgeEl.innerHTML = `<i data-lucide="radio" class="badge-icon"></i> <span id="current-room-type-text">SALA PÚBLICA</span>`;
				}
			}

			const nameEl = document.getElementById("current-room-name");
			if (nameEl) nameEl.textContent = this.currentRoom.name;

			const idCodeEl = document.getElementById("current-room-id-code");
			if (idCodeEl) idCodeEl.textContent = this.currentRoom.roomId;

			const user = getUser();
			const isOwner = !!(user && this.currentRoom && (this.currentRoom.ownerId === user.id || this.currentRoom.createdBy === user.username));

			const members = this.getRoomMembersCount(this.currentRoom);
			const maxMembers = this.currentRoom.maxMembers || 20;
			const streams = Array.isArray(this.currentRoom.activeStreams) ? this.currentRoom.activeStreams.length : 0;

			const membersEl = document.getElementById("current-room-members-count");
			if (membersEl) membersEl.innerHTML = `<i data-lucide="users"></i> ${members}/${maxMembers} membro(s)`;

			const streamsEl = document.getElementById("current-room-streams-count");
			if (streamsEl) streamsEl.innerHTML = `<i data-lucide="radio"></i> ${streams} ao vivo`;

			const copyBtn = document.getElementById("btn-copy-current-room-id");
			if (copyBtn && !copyBtn.querySelector("svg")) {
				copyBtn.innerHTML = `<i data-lucide="copy"></i>`;
			}

			const perms = this.currentRoom.myPermissions;
			const inviteLinkBtn = document.getElementById("btn-open-invite-link");
			if (inviteLinkBtn) {
				const canInvite = this.currentRoom.isFavorite
					? perms?.canCreateInvites !== false
					: isOwner || !this.currentRoom.isPrivate;
				inviteLinkBtn.classList.toggle("hidden", !canInvite);
			}

			const btnManage = document.getElementById("btn-open-room-manage");
			if (btnManage) {
				const canOpenManage = Boolean(
					this.currentRoom.isFavorite && (isOwner || perms?.canManageUsers || perms?.canManagePermissions),
				);
				btnManage.classList.toggle("hidden", !canOpenManage);
			}

			const copyInviteBtn = document.getElementById("btn-copy-invite-code");
			if (copyInviteBtn) {
				if (isOwner && this.currentRoom.inviteCode) {
					copyInviteBtn.classList.remove("hidden");
					copyInviteBtn.title = `Copiar Código de Convite (${this.currentRoom.inviteCode})`;
				} else {
					copyInviteBtn.classList.add("hidden");
				}
			}

			const btnSettings = document.getElementById("btn-room-settings");
			if (btnSettings) {
				if (isOwner) {
					btnSettings.classList.remove("hidden");
				} else {
					btnSettings.classList.add("hidden");
				}
			}

			this.chatManager.setPermissions({
				canChat: perms?.canChat ?? true,
				canSendLinks: perms?.canSendLinks ?? true,
			});
		}

		if (headerPill && headerRoomName) {
			headerPill.classList.remove("hidden");
			headerRoomName.textContent = this.currentRoom.name;
			if (this.currentRoom.roomId === "GERAL") {
				headerPill.classList.remove("is-private");
				if (headerRoomIcon) headerRoomIcon.setAttribute("data-lucide", "globe");
			} else if (this.currentRoom.isPrivate) {
				headerPill.classList.add("is-private");
				if (headerRoomIcon) headerRoomIcon.setAttribute("data-lucide", "lock");
			} else {
				headerPill.classList.remove("is-private");
				if (headerRoomIcon) headerRoomIcon.setAttribute("data-lucide", "radio");
			}
		}

		this.refreshIcons();
	}

	private async refreshRooms(): Promise<boolean> {
		return this.withRefreshSpinner("btn-refresh-rooms", () => this.refreshRoomsNow());
	}

	private async refreshRoomsNow(): Promise<boolean> {
		let ok = false;
		try {
			const res = await getRooms();
			if (res.ok) {
				this.rooms = res.rooms;
				this.roomsLoaded = true;
				ok = true;
			}
		} catch (err) {
			console.warn("[App] Erro ao carregar lista de salas:", err);
		}
		// Falha sem nenhum dado anterior: mostra erro em vez de "nenhuma sala"
		if (!ok && !this.roomsLoaded) {
			const listEl = document.getElementById("rooms-list");
			if (listEl) {
				listEl.innerHTML = `
				<div class="users-empty">
					<i data-lucide="wifi-off"></i>
					<span>Não foi possível carregar as salas. Tentando novamente...</span>
				</div>`;
				this.refreshIcons();
			}
			return false;
		}
		const searchInput = document.getElementById("input-search-rooms") as HTMLInputElement | null;
		const query = searchInput?.value.toLowerCase() ?? "";
		this.renderRoomsList(query);

		// Atualiza o estado da sala ativa e auto-conecta as transmissoes ativas
		if (this.currentRoom) {
			const updated = this.rooms.find((r) => r.roomId === this.currentRoom!.roomId);
			if (updated) {
				this.currentRoom = updated;
				const me = getUser();
				if (me && this.p2pManager?.getIsStreaming()) {
					const hasMyStream = (this.currentRoom.activeStreams ?? []).some((s) => s.userId === me.id);
					if (!hasMyStream) {
						void notifyRoomStream(this.currentRoom.roomId, "start");
					}
				}
				this.autoConnectRoomStreams();
			}
		}
		this.updateCurrentRoomBanner();
		return ok;
	}

	/**
	 * Atualiza só as transmissões ativas da sala atual (endpoint leve /api/rooms/streams).
	 * Se mudou algo, atualiza o banner e conecta nas transmissões novas na hora.
	 */
	private async refreshRoomStreams(): Promise<boolean> {
		const room = this.currentRoom;
		if (!room) return true;

		const result = await getRoomStreams(room.roomId);
		if (result === null) return false;
		const { activeStreams: streams, guests } = result;
		// O usuário pode ter trocado de sala enquanto a requisição estava em andamento
		if (this.currentRoom?.roomId !== room.roomId) return true;

		// Visitantes (navegador) entrando/saindo: atualiza a lista da sala
		const guestKey = (list: { id: string }[] | undefined) => (list ?? []).map((g) => g.id).sort().join(",");
		if (guests && guestKey(guests) !== guestKey(this.currentRoom.guests)) {
			this.currentRoom.guests = guests;
			const listed = this.rooms.find((r) => r.roomId === room.roomId);
			if (listed) listed.guests = guests;
			this.updateCurrentRoomBanner();
			this.renderUsersList();
		}

		const key = (list: { userId: string }[] | undefined) => (list ?? []).map((s) => s.userId).sort().join(",");
		if (key(streams) !== key(this.currentRoom.activeStreams)) {
			this.currentRoom.activeStreams = streams;
			const listed = this.rooms.find((r) => r.roomId === room.roomId);
			if (listed) listed.activeStreams = streams;
			this.updateCurrentRoomBanner();
			this.renderRoomsList((document.getElementById("input-search-rooms") as HTMLInputElement | null)?.value.toLowerCase() ?? "");
		}
		const me = getUser();
		if (me && this.p2pManager?.getIsStreaming() && !(streams ?? []).some((s) => s.userId === me.id)) {
			void notifyRoomStream(room.roomId, "start");
		}
		// Conecta em transmissões ainda fora do grid (sem custo de API: usa os dados acima)
		await this.autoConnectRoomStreams();
		return true;
	}

	private hasRemoteStream(userIdOrPeerId: string): boolean {
		const hasLiveVideo = (s: MediaStream) => s.getVideoTracks().some((t) => t.readyState === "live");
		const direct = this.remoteStreams.get(userIdOrPeerId);
		if (direct && hasLiveVideo(direct.stream)) return true;
		const base = userIdOrPeerId.split(":web:")[0];
		for (const [key, val] of this.remoteStreams.entries()) {
			if ((key === userIdOrPeerId || key === base || key.split(":web:")[0] === base) && hasLiveVideo(val.stream)) {
				return true;
			}
		}
		return false;
	}

	private async autoConnectRoomStreams(): Promise<void> {
		if (!this.currentRoom) return;
		const currentUser = getUser();
		const activeStreams = this.currentRoom.activeStreams || [];

		// 1. Remove qualquer remoteStream que não esteja mais transmitindo nesta sala
		for (const [peerId] of this.remoteStreams) {
			const basePeerId = peerId.split(":web:")[0];
			const isStillStreaming = activeStreams.some((s) => s.userId === peerId || s.userId === basePeerId);
			if (!isStillStreaming) {
				console.log(`[App] Transmissão de ${peerId} encerrada. Removendo do grid.`);
				this.closeStreamPopout(peerId);
				this.p2pManager?.closePeer(peerId);
				this.remoteStreams.delete(peerId);
				this.streamThumbnailsCache.delete(peerId);
				if (this.maximizedStreamId === `stream-card-${peerId}`) {
					this.restoreGridMode();
				} else {
					this.renderLiveStreamsGrid();
				}
			}
		}

		// 2. Conecta a qualquer transmissão ativa na sala que ainda não esteja visível
		if (this.autoConnectInFlight) return;
		this.autoConnectInFlight = true;
		const isLocalDesktopStreaming = Boolean(this.p2pManager?.getIsStreaming());
		try {
			for (const streamInfo of activeStreams) {
				const peerId = streamInfo.userId;
				if (!peerId || (isLocalDesktopStreaming && (peerId === currentUser?.id || streamInfo.username === currentUser?.username)) || this.hasRemoteStream(peerId)) continue;

				// Tentativa recente ainda em andamento: aguarda em vez de reofertar sem parar (15s)
				if (this.p2pManager?.isConnecting(peerId, 15_000)) continue;

				// Inicia ou renegocia a conexão P2P sem derrubar conexões ativas
				console.log(`[App] Detectada stream ativa de ${streamInfo.username} (${peerId}) fora do grid. Iniciando conexão P2P...`);
				await this.p2pManager?.renegotiate(peerId, false);
			}
		} finally {
			this.autoConnectInFlight = false;
		}
	}

	private renderRoomsList(searchQuery = ""): void {
		this.updateCurrentRoomBanner();

		const listEl = document.getElementById("rooms-list");
		if (!listEl) return;

		const filtered = this.rooms.filter(
			(r) =>
				r.name.toLowerCase().includes(searchQuery) ||
				r.roomId.toLowerCase().includes(searchQuery),
		);

		if (filtered.length === 0) {
			listEl.innerHTML = `
				<div class="users-empty">
					<i data-lucide="radio"></i>
					<span>${searchQuery ? "Nenhuma sala encontrada para a busca" : "Nenhuma sala pública disponível"}</span>
				</div>`;
			this.refreshIcons();
			return;
		}

		listEl.innerHTML = filtered
			.map((r) => {
				const isActive = this.currentRoom?.roomId === r.roomId;
				const streamCount = Array.isArray(r.activeStreams) ? r.activeStreams.length : 0;
				const membersCount = isActive ? Math.max(1, this.getRoomMembersCount(r)) : this.getRoomMembersCount(r);
				const maxMembers = r.maxMembers || 15;
				const isGlobal = r.roomId === "GERAL";

				return `
				<div class="room-item ${isActive ? "active" : ""} ${isGlobal ? "room-global" : ""}" data-room-id="${r.roomId}">
					<div class="room-item-main">
						<div class="room-item-header">
							<div class="room-item-title-wrap">
								<i data-lucide="${isGlobal ? "globe" : r.isPrivate ? "lock" : "radio"}" class="room-item-icon ${r.isPrivate ? "icon-private" : "icon-public"}"></i>
								<span class="room-item-name" title="${this.escapeHtml(r.name)}">${this.escapeHtml(r.name)}</span>
							</div>
							<div class="room-item-badges">
								${isActive ? '<span class="badge-current-room">ATUAL</span>' : ""}
								${isGlobal ? '<span class="badge-current-room">GLOBAL</span>' : ""}
								${r.isFavorite ? '<span class="badge-room-pinned" title="Sala Fixa (Link Fixo Permanente)">⭐ FIXA</span>' : r.pinnedUntil && new Date(r.pinnedUntil).getTime() > Date.now() ? '<span class="badge-room-pinned" title="Sala Fixa (Não expira)"><i data-lucide="pin" style="width:10px;height:10px;"></i> FIXA</span>' : ""}
								${streamCount > 0 ? `<span class="badge-room-live"><span class="live-dot"></span>${streamCount} live</span>` : ""}
							</div>
						</div>
						<div class="room-item-meta">
							<code class="room-item-id">${r.roomId}</code>
							<span class="room-item-dot">·</span>
							<span class="room-item-members"><i data-lucide="users"></i> ${membersCount}/${maxMembers}</span>
							${r.createdBy ? `<span class="room-item-dot">·</span><span class="room-item-creator">por ${this.escapeHtml(r.createdBy)}</span>` : ""}
						</div>
					</div>
				</div>`;
			})
			.join("");

		listEl.querySelectorAll<HTMLElement>(".room-item").forEach((item) => {
			item.addEventListener("click", async () => {
				const roomId = item.dataset.roomId!;
				const targetRoom = this.rooms.find((r) => r.roomId === roomId);
				if (!targetRoom) return;

				if (targetRoom.isPrivate && this.currentRoom?.roomId !== targetRoom.roomId) {
					this.targetJoinRoomId = targetRoom.roomId;
					const titleEl = document.getElementById("join-room-target-name");
					if (titleEl) titleEl.textContent = `${targetRoom.name} (${targetRoom.roomId})`;
					const modal = document.getElementById("modal-join-room-password");
					if (modal) modal.classList.remove("hidden");
					const passInput = document.getElementById("join-room-password") as HTMLInputElement | null;
					if (passInput) passInput.value = "";
					const errorEl = document.getElementById("join-room-error");
					if (errorEl) errorEl.textContent = "";
					passInput?.focus();
					this.refreshIcons();
				} else {
					const res = await joinRoom(targetRoom.roomId);
					if (res.ok && res.room) {
						await this.onRoomSelected(res.room);
					} else if (!res.ok) {
						void this.showAlert(res.error || "Não foi possível entrar na sala.");
					}
				}
			});
		});

		this.refreshIcons();
	}

	private async onRoomSelected(room: RoomInfo): Promise<void> {
		if (this.currentRoom && this.currentRoom.roomId !== room.roomId) {
			if (this.p2pManager?.getIsStreaming()) {
				await this.stopStreaming();
			}
			await leaveRoom(this.currentRoom.roomId);
			this.p2pManager?.hangupAll();
			this.remoteStreams.clear();
		}

		// Garante que o estado de tela maximizada seja resetado ao trocar ou entrar em sala
		this.maximizedStreamId = null;
		const rightSectionEl = document.querySelector(".right-section");
		rightSectionEl?.classList.remove("maximized-active");
		const gridEl = document.getElementById("live-streams-grid");
		gridEl?.classList.remove("maximized-active");

		this.currentRoom = room;
		console.log(`[App] Entrou na sala: ${room.name} (${room.roomId})`);

		const me = getUser();
		if (me) {
			void this.chatManager.joinRoom(room.roomId, {
				id: me.id,
				username: me.username,
				nickname: me.nickname,
				avatar: me.avatar,
			});
			this.chatManager.setRoomMembers(
				this.getVisibleUsers().map((u) => ({
					id: u.id,
					username: u.username,
					nickname: u.nickname,
					avatar: u.avatar,
				})),
			);
		}

		// Renderiza o grid imediatamente para dar feedback visual de conexão instantâneo (0ms)
		this.renderLiveStreamsGrid();

		if (this.p2pManager?.getIsStreaming()) {
			await notifyRoomStream(room.roomId, "start").catch((err) =>
				console.warn("[App] Falha ao anunciar transmissão ao entrar na sala:", err),
			);
		}
		this.updateCurrentRoomBanner();
		this.checkCanStartStream();

		// Exibe a aba de membros da sala no painel direito
		const tabUsers = document.getElementById("panel-tab-users");
		tabUsers?.classList.remove("hidden");

		// Auto-conecta as transmissões ativas já em andamento na sala
		await this.autoConnectRoomStreams();
	}

	private getStreamerProfile(peerId: string, username: string): { avatar?: string | null; nickname?: string; isGuest?: boolean } {
		const baseId = peerId.split(":web:")[0];
		const isGuest = peerId.startsWith("guest-") || peerId.startsWith("gst_") || peerId.startsWith("gst-") ||
			baseId.startsWith("guest-") || baseId.startsWith("gst_") || baseId.startsWith("gst-");

		// 1. Checa streams ativas da sala atual (onde o servidor já retorna avatar e guest)
		const roomStream = this.currentRoom?.activeStreams?.find(
			(s) => s.userId === peerId || s.userId === baseId || s.username?.toLowerCase() === username.toLowerCase(),
		);
		if (roomStream) {
			return {
				avatar: (roomStream as any).avatar,
				nickname: (roomStream as any).nickname || roomStream.username,
				isGuest: Boolean((roomStream as any).guest || isGuest),
			};
		}
		// 2. Checa convidados registrados na sala
		const guest = this.currentRoom?.guests?.find((g) => g.id === peerId || g.id === baseId);
		if (guest) {
			return { nickname: guest.name, isGuest: true };
		}
		// 3. Checa usuários online
		const online = this.onlineUsers?.find(
			(u) => u.id === peerId || u.id === baseId || u.username?.toLowerCase() === username.toLowerCase(),
		);
		if (online) {
			return { avatar: online.avatar, nickname: online.nickname || online.username, isGuest: false };
		}
		// 4. Checa amigos
		const friend = this.friends?.find(
			(f) => f.id === peerId || f.id === baseId || f.username?.toLowerCase() === username.toLowerCase(),
		);
		if (friend) {
			return { avatar: friend.avatar, nickname: friend.nickname || friend.username, isGuest: false };
		}
		return { isGuest };
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  LIVE MULTI-STREAM GRID & MAXIMIZE
	// ------------------------------------------------------------------------------------------------------------------------------
	private renderLiveStreamsGrid(): void {
		const gridEl = document.getElementById("live-streams-grid");
		if (!gridEl) return;

		const isLocalStreaming = this.p2pManager?.getIsStreaming() && this.previewStream;

		const myId = getUser()?.id;
		const myUsername = getUser()?.username;
		const isLocalDesktopStreaming = Boolean(this.p2pManager?.getIsStreaming());
		const activeRoomStreams = (this.currentRoom?.activeStreams ?? []).filter(
			(s) => !(isLocalDesktopStreaming && (s.userId === myId || s.username === myUsername)) && !this.hasRemoteStream(s.userId),
		);

		if (this.remoteStreams.size === 0 && !isLocalStreaming) {
			if (activeRoomStreams.length > 0) {
				const rightSectionEl = document.querySelector(".right-section");
				rightSectionEl?.classList.remove("maximized-active");
				gridEl.classList.remove("maximized-active");
				gridEl.dataset.count = activeRoomStreams.length.toString();

				gridEl.innerHTML = activeRoomStreams
					.map((s) => {
						const profile = this.getStreamerProfile(s.userId, s.username);
						const displayName = profile.nickname || s.username;
						let avatarHtml = `<i data-lucide="video"></i>`;
						if (!profile.isGuest) {
							if (profile.avatar) {
								avatarHtml = `<img src="${this.escapeHtml(profile.avatar)}" alt="${this.escapeHtml(displayName)}" class="stream-card-avatar" />`;
							} else {
								avatarHtml = `<span class="stream-card-avatar-initial">${this.escapeHtml(((displayName || "U")[0] || "U").toUpperCase())}</span>`;
							}
						}
						return `
						<div class="stream-card stream-card-connecting" data-peer-id="${s.userId}">
							<div class="stream-card-header">
								<div class="stream-card-user">
									${avatarHtml}
									<span>Transmissão de ${this.escapeHtml(displayName)}</span>
								</div>
								<div class="stream-card-actions">
									<span class="badge badge-connecting"><i data-lucide="loader-2" class="animate-spin"></i> CONECTANDO</span>
								</div>
							</div>
							<div class="stream-card-connecting-body">
								<div class="stream-spinner"></div>
								<p>Conectando à transmissão de <b>${this.escapeHtml(displayName)}</b>...</p>
								<button class="btn btn-secondary btn-sm btn-reconnect-stream" data-peer-id="${s.userId}" type="button" style="margin-top: 6px;">
									<i data-lucide="refresh-cw"></i> Reconectar
								</button>
							</div>
						</div>
					`;
					})
					.join("");

				gridEl.querySelectorAll<HTMLButtonElement>(".btn-reconnect-stream").forEach((btn) => {
					btn.addEventListener("click", async (e) => {
						e.stopPropagation();
						const peerId = btn.dataset.peerId;
						if (peerId) {
							btn.disabled = true;
							btn.innerHTML = `<i data-lucide="loader-2" class="animate-spin"></i> Conectando...`;
							this.refreshIcons();
							await this.p2pManager?.renegotiate(peerId, true);
						}
					});
				});

				this.refreshIcons();
				return;
			}

			const rightSectionEl = document.querySelector(".right-section");
			rightSectionEl?.classList.remove("maximized-active");
			gridEl.classList.remove("maximized-active");
			gridEl.dataset.count = "0";

			gridEl.innerHTML = `
				<div id="main-grid-placeholder" class="main-grid-placeholder">
					<i data-lucide="radio" class="placeholder-lucide-icon"></i>
					<h3>Transmissões ao Vivo</h3>
					<p>Nenhuma transmissão ativa nesta sala. Clique em <b>Iniciar transmissão</b> para escolher uma tela ou janela!</p>
				</div>`;
			this.refreshIcons();
			return;
		}

		const totalStreams = (isLocalStreaming ? 1 : 0) + this.remoteStreams.size + activeRoomStreams.length;
		gridEl.dataset.count = totalStreams.toString();

		// Remove placeholder caso exista
		document.getElementById("main-grid-placeholder")?.remove();

		// 1. Gerencia o Card de Transmissão Local
		let localCard = document.getElementById("stream-card-local") as HTMLElement | null;
		if (isLocalStreaming && this.previewStream) {
			const isMax = this.maximizedStreamId === "local-preview";
			if (!localCard) {
				localCard = document.createElement("div");
				localCard.className = `stream-card ${isMax ? "maximized" : ""}`;
				localCard.id = "stream-card-local";

				const user = getUser();
				const userAvatar = user?.avatar;
				const userName = user?.nickname || user?.username || "Você";
				const avatarHtml = userAvatar
					? `<img src="${this.escapeHtml(userAvatar)}" alt="${this.escapeHtml(userName)}" class="stream-card-avatar" />`
					: `<span class="stream-card-avatar-initial">${this.escapeHtml(((userName || "V")[0] || "V").toUpperCase())}</span>`;

				localCard.innerHTML = `
					<div class="stream-card-header">
						<div class="stream-card-user">
							${avatarHtml}
							<span>${this.escapeHtml(userName)} (Você Transmitindo)</span>
						</div>
						<div class="stream-card-actions">
							${this.popoutButtonHtml("local-preview")}
							${this.fullscreenButtonHtml()}
							<span class="badge badge-live">AO VIVO</span>
						</div>
					</div>
					<div class="stream-card-preview-wrap ${isMax ? "hidden" : ""}">
						<div class="stream-card-center-overlay">
							<div class="stream-card-play-pill">
								<i data-lucide="play" class="stream-card-play-icon"></i>
								<span>Abrir Transmissão</span>
							</div>
						</div>
					</div>
					<video class="stream-card-video" autoplay playsinline muted></video>`;

				const videoEl = localCard.querySelector("video") as HTMLVideoElement;
				videoEl.srcObject = this.previewStream;
				videoEl.muted = true;
				videoEl.play().catch(() => { });

				localCard.addEventListener("click", () => {
					if (this.activePopouts.has("local-preview")) return;
					this.toggleMaximizeStreamCard("local-preview", localCard!);
				});
				this.bindFullscreenButton(localCard, "local-preview");
				this.bindPopoutButton(localCard, "local-preview", user?.username ?? "Você", this.previewStream);
				this.attachVideoZoomPan(localCard, videoEl);

				gridEl.appendChild(localCard);
			} else {
				const videoEl = localCard.querySelector("video") as HTMLVideoElement | null;
				if (videoEl && videoEl.srcObject !== this.previewStream) {
					videoEl.srcObject = this.previewStream;
					videoEl.muted = true;
					videoEl.play().catch(() => {});
				}
			}

			if (this.activePopouts.has("local-preview")) {
				if (!localCard.classList.contains("is-popped-out")) {
					localCard.classList.add("is-popped-out");
					localCard.appendChild(this.createPoppedOverlayElement("local-preview"));
				}
				const popData = this.activePopouts.get("local-preview");
				const videoEl = localCard.querySelector("video") as HTMLVideoElement | null;
				if (popData?.win && videoEl) {
					videoEl.srcObject = null;
					videoEl.pause();
				}
			} else {
				localCard.classList.remove("is-popped-out");
				localCard.querySelector(".stream-card-popped-overlay")?.remove();
			}
		} else if (localCard) {
			localCard.remove();
		}

		// 2. Gerencia os Cards de Transmissões Remotas
		const currentRemotePeerIds = new Set<string>();
		for (const [peerId, remoteData] of this.remoteStreams) {
			currentRemotePeerIds.add(peerId);
			const cardId = `stream-card-${peerId}`;
			const isMax = this.maximizedStreamId === cardId;
			let remoteCard = document.getElementById(cardId) as HTMLElement | null;

			if (!remoteCard) {
				remoteCard = document.createElement("div");
				remoteCard.className = `stream-card ${isMax ? "maximized" : ""}`;
				remoteCard.id = cardId;

				const savedVol = this.getSavedStreamVolume(peerId);
				const volIcon = savedVol === 0 ? "volume-x" : (savedVol < 50 ? "volume-1" : "volume-2");

				const isWebTab = peerId.includes(":web:");
				const isSelfWeb = isWebTab && (remoteData.username === myUsername || peerId.startsWith(myId + ":web:"));
				const profile = this.getStreamerProfile(peerId, remoteData.username);
				const displayName = isSelfWeb ? `${profile.nickname || remoteData.username} (Navegador)` : (profile.nickname || remoteData.username);

				let avatarHtml = `<i data-lucide="video"></i>`;
				if (!profile.isGuest) {
					if (profile.avatar) {
						avatarHtml = `<img src="${this.escapeHtml(profile.avatar)}" alt="${this.escapeHtml(displayName)}" class="stream-card-avatar" />`;
					} else {
						avatarHtml = `<span class="stream-card-avatar-initial">${this.escapeHtml(((displayName || "U")[0] || "U").toUpperCase())}</span>`;
					}
				}

				remoteCard.innerHTML = `
					<div class="stream-card-header">
						<div class="stream-card-user">
							${avatarHtml}
							<span>Transmissão de ${this.escapeHtml(displayName)}</span>
						</div>
						<div class="stream-card-actions">
							<span class="badge-stream-quality hidden"></span>
							<div class="stream-volume-control" title="Volume da transmissão">
								<button class="stream-vol-btn" title="Silenciar / Ativar som" type="button">
									<i data-lucide="${volIcon}"></i>
								</button>
								<input type="range" class="stream-vol-slider" min="0" max="100" value="${savedVol}">
								<span class="stream-vol-percent">${savedVol}%</span>
							</div>
							${this.popoutButtonHtml(peerId)}
							${this.fullscreenButtonHtml()}
							<span class="badge badge-live">AO VIVO</span>
						</div>
					</div>
					<div class="stream-card-preview-wrap ${isMax ? "hidden" : ""}">
						<div class="stream-card-center-overlay">
							<div class="stream-card-play-pill">
								<i data-lucide="play" class="stream-card-play-icon"></i>
								<span>Abrir Transmissão</span>
							</div>
						</div>
					</div>
					<video class="stream-card-video" autoplay playsinline></video>`;

				const videoEl = remoteCard.querySelector("video") as HTMLVideoElement;
				const qualityEl = remoteCard.querySelector(".badge-stream-quality") as HTMLSpanElement | null;
				const volBtn = remoteCard.querySelector(".stream-vol-btn") as HTMLButtonElement;
				const volSlider = remoteCard.querySelector(".stream-vol-slider") as HTMLInputElement;
				const volPercent = remoteCard.querySelector(".stream-vol-percent") as HTMLSpanElement;

				const syncQualityBadge = () => {
					if (!qualityEl || videoEl.videoHeight <= 0) return;
					const h = videoEl.videoHeight;
					const resTag = h >= 2160 ? "4K" : h >= 1440 ? "1440p" : h >= 1080 ? "1080p" : h >= 720 ? "720p" : `${h}p`;
					const fps = Math.round(remoteData.stream.getVideoTracks()[0]?.getSettings?.().frameRate || 0);
					qualityEl.textContent = fps >= 50 ? `Estável • ${resTag} 60fps` : `Estável • ${resTag}`;
					qualityEl.classList.remove("hidden");
				};
				videoEl.addEventListener("loadedmetadata", syncQualityBadge);
				videoEl.addEventListener("resize", syncQualityBadge);
				this.attachVideoZoomPan(remoteCard, videoEl);

				videoEl.srcObject = remoteData.stream;
				videoEl.volume = savedVol / 100;
				videoEl.muted = !isMax || savedVol === 0;
				videoEl.play().catch(() => { });

				const updateVolumeUI = (volume: number) => {
					const isCurrentMax = this.maximizedStreamId === cardId;
					videoEl.volume = volume / 100;
					videoEl.muted = !isCurrentMax || volume === 0;
					volSlider.value = volume.toString();
					volPercent.textContent = `${volume}%`;
					this.setSavedStreamVolume(peerId, volume);

					const currentIcon = volume === 0 ? "volume-x" : (volume < 50 ? "volume-1" : "volume-2");
					volBtn.innerHTML = `<i data-lucide="${currentIcon}"></i>`;
					volBtn.title = volume === 0 ? "Ativar som" : "Silenciar";
					this.refreshIcons();
				};

				volSlider.addEventListener("click", (e) => e.stopPropagation());
				volSlider.addEventListener("input", (e) => {
					e.stopPropagation();
					const val = parseInt(volSlider.value, 10) || 0;
					updateVolumeUI(val);
				});

				volBtn.addEventListener("click", (e) => {
					e.stopPropagation();
					const current = parseInt(volSlider.value, 10) || 0;
					if (current > 0) {
						remoteCard!.dataset.prevVolume = current.toString();
						updateVolumeUI(0);
					} else {
						const prev = parseInt(remoteCard!.dataset.prevVolume || "100", 10) || 100;
						updateVolumeUI(prev);
					}
				});

				remoteCard.addEventListener("click", () => {
					if (this.activePopouts.has(peerId)) {
						const popData = this.activePopouts.get(peerId);
						if (popData?.win && !popData.win.closed) {
							popData.win.focus();
						}
						return;
					}
					this.toggleMaximizeStreamCard(cardId, remoteCard!);
				});
				this.bindFullscreenButton(remoteCard, cardId);
				this.bindPopoutButton(remoteCard, peerId, remoteData.username, remoteData.stream);

				gridEl.appendChild(remoteCard);
			} else {
				const videoEl = remoteCard.querySelector("video") as HTMLVideoElement | null;
				if (videoEl && videoEl.srcObject !== remoteData.stream) {
					videoEl.srcObject = remoteData.stream;
					videoEl.play().catch(() => {});
				}
			}

			if (this.activePopouts.has(peerId)) {
				if (!remoteCard.classList.contains("is-popped-out")) {
					remoteCard.classList.add("is-popped-out");
					remoteCard.appendChild(this.createPoppedOverlayElement(peerId));
				}
				const popData = this.activePopouts.get(peerId);
				const videoEl = remoteCard.querySelector("video") as HTMLVideoElement | null;
				if (popData?.win && videoEl) {
					videoEl.srcObject = null;
					videoEl.pause();
				}
			} else {
				remoteCard.classList.remove("is-popped-out");
				remoteCard.querySelector(".stream-card-popped-overlay")?.remove();
			}
		}

		// Remove cards remotos que não estão mais ativos
		gridEl.querySelectorAll<HTMLElement>(".stream-card").forEach((c) => {
			if (c.id.startsWith("stream-card-") && c.id !== "stream-card-local") {
				const peerId = c.id.replace("stream-card-", "");
				if (!currentRemotePeerIds.has(peerId)) {
					c.remove();
				}
			}
		});

		// 3. Remove cards de conexão que já conectaram ou não existem mais
		gridEl.querySelectorAll<HTMLElement>(".stream-card-connecting").forEach((c) => {
			const peerId = c.dataset.peerId;
			if (!peerId || this.hasRemoteStream(peerId) || !activeRoomStreams.some((s) => s.userId === peerId)) {
				c.remove();
			}
		});

		// Adiciona cards de conexão para streams pendentes
		for (const s of activeRoomStreams) {
			if (gridEl.querySelector(`.stream-card-connecting[data-peer-id="${s.userId}"]`)) continue;

			const connCard = document.createElement("div");
			connCard.className = "stream-card stream-card-connecting";
			connCard.dataset.peerId = s.userId;
			connCard.innerHTML = `
				<div class="stream-card-header">
					<div class="stream-card-user">
						<i data-lucide="video"></i>
						<span>Transmissão de ${this.escapeHtml(s.username)}</span>
					</div>
					<div class="stream-card-actions">
						<span class="badge badge-connecting"><i data-lucide="loader-2" class="animate-spin"></i> CONECTANDO</span>
					</div>
				</div>
				<div class="stream-card-connecting-body">
					<div class="stream-spinner"></div>
					<p>Conectando à transmissão de <b>${this.escapeHtml(s.username)}</b>...</p>
					<button class="btn btn-secondary btn-sm btn-reconnect-stream" data-peer-id="${s.userId}" type="button" style="margin-top: 6px;">
						<i data-lucide="refresh-cw"></i> Reconectar
					</button>
				</div>`;

			const btn = connCard.querySelector(".btn-reconnect-stream") as HTMLButtonElement | null;
			btn?.addEventListener("click", async (e) => {
				e.stopPropagation();
				if (s.userId) {
					btn.disabled = true;
					btn.innerHTML = `<i data-lucide="loader-2" class="animate-spin"></i> Conectando...`;
					this.refreshIcons();
					await this.p2pManager?.renegotiate(s.userId, true);
				}
			});

			gridEl.appendChild(connCard);
		}

		if (this.maximizedStreamId) {
			const rightSectionEl = document.querySelector(".right-section");
			if (rightSectionEl) rightSectionEl.classList.add("maximized-active");
			if (gridEl) gridEl.classList.add("maximized-active");

			const otherCards: Array<{ cardId: string; cardEl: HTMLElement; label: string }> = [];
			gridEl.querySelectorAll<HTMLElement>(".stream-card").forEach((c) => {
				const isCurrentMax = (c.id === "stream-card-local" && this.maximizedStreamId === "local-preview") || (c.id === this.maximizedStreamId);
				const videoEl = c.querySelector("video");
				if (isCurrentMax) {
					c.classList.add("maximized");
					c.style.display = "";
					if (videoEl && c.id !== "stream-card-local") {
						const peerId = c.id.replace("stream-card-", "");
						const savedVol = this.getSavedStreamVolume(peerId);
						videoEl.volume = savedVol / 100;
						videoEl.muted = savedVol === 0;
					}
				} else {
					c.style.display = "none";
					if (videoEl) videoEl.muted = true;
					if (!c.classList.contains("stream-card-connecting")) {
						const label =
							c.querySelector(".stream-card-user > span:not(.stream-card-avatar-initial)")?.textContent?.trim() ||
							"Outra transmissão";
						const targetId = c.id === "stream-card-local" ? "local-preview" : c.id;
						otherCards.push({ cardId: targetId, cardEl: c, label });
					}
				}
			});

			let miniDock = gridEl.querySelector<HTMLElement>(".stream-mini-dock");
			if (otherCards.length > 0) {
				if (!miniDock) {
					miniDock = document.createElement("div");
					miniDock.className = "stream-mini-dock";
					gridEl.appendChild(miniDock);
				}
				miniDock.innerHTML = otherCards
					.map(
						(o) => `<button type="button" class="stream-mini-pill" data-target-card="${this.escapeHtml(o.cardId)}">
							<span class="stream-mini-pill-dot"></span>
							<span>${this.escapeHtml(o.label)}</span>
						</button>`,
					)
					.join("");
				miniDock.querySelectorAll<HTMLButtonElement>(".stream-mini-pill").forEach((btn) => {
					btn.addEventListener("click", (e) => {
						e.stopPropagation();
						const targetCardId = btn.dataset.targetCard;
						const match = otherCards.find((x) => x.cardId === targetCardId);
						if (match) {
							this.maximizeStreamCard(match.cardId, match.cardEl);
							this.renderLiveStreamsGrid();
						}
					});
				});
			} else {
				miniDock?.remove();
			}
		} else {
			gridEl.querySelector(".stream-mini-dock")?.remove();
			const rightSectionEl = document.querySelector(".right-section");
			if (rightSectionEl) rightSectionEl.classList.remove("maximized-active");
			if (gridEl) gridEl.classList.remove("maximized-active");

			// Garante que todas as transmissões fiquem com áudio mudo no modo preview/grid
			gridEl.querySelectorAll<HTMLVideoElement>(".stream-card video").forEach((v) => {
				v.muted = true;
			});
		}

		this.refreshIcons();
	}

	private captureInitialThumbnail(_videoEl: HTMLVideoElement, _canvasEl?: HTMLCanvasElement, _streamId?: string): void {
		// Substituído por renderização direta em <video class="stream-card-video"> com aceleração por hardware
	}

	private updateAllThumbnails(): void {
		// Substituído por renderização direta em <video class="stream-card-video"> com aceleração por hardware
	}

	private updateCardThumbnail(_videoEl: HTMLVideoElement, _canvasEl?: HTMLCanvasElement, _streamId?: string): void {
		// Substituído por renderização direta em <video class="stream-card-video"> com aceleração por hardware
	}

	private toggleMaximizeStreamCard(cardId: string, cardEl: HTMLElement): void {
		if (this.maximizedStreamId === cardId) {
			this.restoreGridMode();
		} else {
			this.maximizeStreamCard(cardId, cardEl);
		}
	}


	// ══════════════════════════════════════════════════════════════
	//  JANELAS POP-OUT / PICTURE-IN-PICTURE DE TRANSMISSÃO
	// ══════════════════════════════════════════════════════════════

	private popoutButtonHtml(streamId: string): string {
		const isPopped = this.activePopouts.has(streamId);
		return `<button type="button" class="stream-popout-btn ${isPopped ? "active" : ""}" data-stream-id="${streamId}" title="${isPopped ? "Reanexar ao aplicativo" : "Desatarrachar em janela pop-out (PiP)"}">
			<i data-lucide="${isPopped ? "minimize-2" : "external-link"}"></i>
		</button>`;
	}

	private bindPopoutButton(cardEl: HTMLElement, streamId: string, username: string, stream: MediaStream): void {
		cardEl.querySelector(".stream-popout-btn")?.addEventListener("click", (e) => {
			e.stopPropagation();
			void this.toggleStreamPopout(streamId, username, stream, cardEl);
		});
	}

	private createPoppedOverlayElement(streamId: string): HTMLElement {
		const overlay = document.createElement("div");
		overlay.className = "stream-card-popped-overlay";
		overlay.innerHTML = `
			<div class="stream-card-popped-icon">
				<i data-lucide="external-link"></i>
			</div>
			<div class="stream-card-popped-title">Janela Pop-out Ativa</div>
			<div class="stream-card-popped-desc">Esta transmissão está desatarrachada e flutuando na sua tela.</div>
			<button type="button" class="stream-card-popped-btn btn-reattach-stream" data-stream-id="${streamId}">
				<i data-lucide="arrow-down-left"></i> Reanexar ao aplicativo
			</button>
		`;
		overlay.querySelector(".btn-reattach-stream")?.addEventListener("click", (e) => {
			e.stopPropagation();
			this.reattachStream(streamId);
		});
		return overlay;
	}

	private async toggleStreamPopout(streamId: string, username: string, stream: MediaStream, cardEl?: HTMLElement | null): Promise<void> {
		if (this.activePopouts.has(streamId)) {
			this.reattachStream(streamId);
		} else {
			await this.openStreamPopout(streamId, username, stream, cardEl);
		}
	}

	private async openStreamPopout(streamId: string, username: string, stream: MediaStream, cardEl?: HTMLElement | null): Promise<void> {
		const existing = this.activePopouts.get(streamId);
		if (existing?.win && !existing.win.closed) {
			existing.win.focus();
			return;
		}

		const cardId = `stream-card-${streamId}`;
		const card = document.getElementById(cardId) || cardEl;
		const videoEl = card?.querySelector("video") as HTMLVideoElement | null;

		if (!videoEl && !stream) {
			void this.showAlert("Elemento de vídeo não encontrado para abrir pop-out.");
			return;
		}

		if (videoEl) {
			videoEl.play().catch(() => {});
		}

		const width = 720;
		const height = 405;
		let popWin: Window | null = null;

		// 1. Abre via window.open (cria uma janela BrowserWindow nativa configurada no main.ts com alwaysOnTop e resizable)
		try {
			const winName = `shiro_popout_${streamId}_${Date.now()}`;
			popWin = window.open(
				"about:blank",
				winName,
				`width=${width},height=${height},menubar=no,status=no,toolbar=no,resizable=yes`
			);
		} catch (err) {
			console.warn("[Popout] window.open falhou, tentando DocumentPiP/PiP nativo:", err);
		}

		// 2. Se window.open não retornou, tenta documentPictureInPicture
		if (!popWin) {
			try {
				if ("documentPictureInPicture" in window && typeof (window as any).documentPictureInPicture?.requestWindow === "function") {
					popWin = await (window as any).documentPictureInPicture.requestWindow({ width, height });
				}
			} catch (err) {
				console.warn("[Popout] documentPictureInPicture não disponível:", err);
			}
		}

		if (popWin) {
			const init = () => {
				if (!popWin || popWin.closed) return;
				this.setupDocumentPipWindow(streamId, username, stream, popWin);
			};

			if (popWin.document && popWin.document.readyState === "complete") {
				init();
			} else if (popWin.document) {
				popWin.onload = init;
				setTimeout(init, 60);
			} else {
				setTimeout(init, 100);
			}
			return;
		}

		// 3. Fallback: Picture-in-Picture nativo do elemento HTML5 de vídeo
		if (videoEl && typeof videoEl.requestPictureInPicture === "function") {
			try {
				await videoEl.requestPictureInPicture();
				this.activePopouts.set(streamId, { videoEl, username, stream });

				const onLeavePiP = () => {
					videoEl.removeEventListener("leavepictureinpicture", onLeavePiP);
					if (this.activePopouts.has(streamId)) {
						this.activePopouts.delete(streamId);
						this.renderLiveStreamsGrid();
					}
				};
				videoEl.addEventListener("leavepictureinpicture", onLeavePiP);

				this.renderLiveStreamsGrid();
				return;
			} catch (err) {
				console.error("[Popout] requestPictureInPicture falhou:", err);
				void this.showAlert("Não foi possível ativar o modo pop-out.");
				return;
			}
		}

		void this.showAlert("Seu sistema não possui suporte a Picture-in-Picture.");
	}

	private setupDocumentPipWindow(streamId: string, username: string, stream: MediaStream, popWin: Window): void {
		this.activePopouts.set(streamId, { win: popWin, username, stream });

		const doc = popWin.document;
		doc.title = `Transmissão de ${username} · Shiro Screen Share`;

		const isLocal = streamId === "local-preview" || streamId === "local";
		const savedVol = isLocal ? 0 : this.getSavedStreamVolume(streamId);

		doc.head.innerHTML = `
			<meta charset="UTF-8">
			<title>Transmissão de ${this.escapeHtml(username)}</title>
			<style>
				* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
				body, html {
					width: 100%;
					height: 100%;
					background: #08090c;
					color: #fff;
					font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
					overflow: hidden;
				}
				.popout-container {
					position: relative;
					width: 100%;
					height: 100%;
					display: flex;
					align-items: center;
					justify-content: center;
					background: #000;
				}
				.popout-container:active {
					cursor: grabbing;
				}
				video {
					width: 100%;
					height: 100%;
					object-fit: contain;
					background: #000;
					pointer-events: auto;
					cursor: grab;
					image-rendering: high-quality;
					image-rendering: -webkit-optimize-contrast;
					transform: none !important;
					filter: none !important;
				}
				video:active {
					cursor: grabbing;
				}
				/* Faixa no topo para arrasto nativo da janela */
				.popout-top-drag-strip {
					position: absolute;
					top: 0;
					left: 0;
					right: 0;
					height: 16px;
					z-index: 90;
					-webkit-app-region: drag;
					cursor: grab;
				}
				/* Barra de ferramentas com botões e arrasto */
				.popout-toolbar {
					position: absolute;
					top: 0;
					left: 0;
					right: 0;
					height: 44px;
					display: flex;
					align-items: center;
					justify-content: space-between;
					padding: 0 12px;
					background: linear-gradient(180deg, rgba(8, 9, 12, 0.95) 0%, rgba(8, 9, 12, 0.75) 65%, transparent 100%);
					opacity: 0;
					visibility: hidden;
					pointer-events: none;
					transition: opacity 0.2s ease, visibility 0.2s ease;
					z-index: 100;
					-webkit-app-region: drag;
					cursor: grab;
				}
				.popout-container:hover .popout-toolbar,
				.popout-toolbar:hover,
				.popout-toolbar.visible {
					opacity: 1 !important;
					visibility: visible !important;
					pointer-events: auto !important;
				}
				.popout-meta {
					display: flex;
					align-items: center;
					gap: 8px;
					font-size: 11px;
					font-weight: 600;
					text-shadow: 0 1px 3px rgba(0,0,0,0.8);
					-webkit-app-region: drag;
					cursor: grab;
				}
				.popout-badge {
					background: #e0284f;
					color: #fff;
					font-size: 9px;
					font-weight: 800;
					padding: 2px 6px;
					border-radius: 4px;
					letter-spacing: 0.5px;
					flex-shrink: 0;
				}
				.popout-drag-icon {
					color: rgba(255, 255, 255, 0.4);
					font-size: 11px;
				}
				.popout-controls {
					display: flex;
					align-items: center;
					gap: 6px;
					-webkit-app-region: no-drag !important;
					pointer-events: auto !important;
				}
				.popout-controls * {
					-webkit-app-region: no-drag !important;
				}
				.popout-btn {
					background: rgba(22, 25, 33, 0.9);
					border: 1px solid rgba(255, 255, 255, 0.2);
					color: #fff;
					border-radius: 6px;
					padding: 6px 12px;
					font-size: 12px;
					font-weight: 600;
					display: inline-flex;
					align-items: center;
					gap: 6px;
					cursor: pointer !important;
					backdrop-filter: blur(10px);
					transition: all 0.15s ease;
					-webkit-app-region: no-drag !important;
					pointer-events: auto !important;
				}
				.popout-btn:hover {
					background: #8e44f3;
					border-color: #8e44f3;
					transform: translateY(-1px);
				}
				.popout-btn-primary {
					background: #8e44f3;
					border-color: #a86bf5;
				}
				.popout-btn-primary:hover {
					background: #7b31dd;
				}
				.popout-btn-close {
					padding: 6px 10px;
					font-weight: 700;
					font-size: 13px;
				}
				.popout-btn-close:hover {
					background: #e0284f;
					border-color: #e0284f;
				}
				.popout-vol-wrap {
					display: flex;
					align-items: center;
					gap: 4px;
					background: rgba(22, 25, 33, 0.9);
					border: 1px solid rgba(255, 255, 255, 0.2);
					border-radius: 6px;
					padding: 4px 8px;
					-webkit-app-region: no-drag !important;
					pointer-events: auto !important;
				}
				.popout-vol-slider {
					width: 55px;
					height: 4px;
					accent-color: #8e44f3;
					cursor: pointer !important;
					-webkit-app-region: no-drag !important;
				}
				.popout-vol-mute-btn {
					background: transparent;
					border: none;
					color: #fff;
					cursor: pointer !important;
					font-size: 13px;
					display: flex;
					align-items: center;
					justify-content: center;
					padding: 0 2px;
					-webkit-app-region: no-drag !important;
				}
			</style>
		`;

		doc.body.innerHTML = `
			<div class="popout-container">
				<div class="popout-top-drag-strip" title="Arraste para mover a janela"></div>
				<video autoplay playsinline></video>
				<div class="popout-toolbar">
					<div class="popout-meta" title="Arraste para mover a janela de transmissão">
						<span class="popout-badge">AO VIVO</span>
						<span class="popout-drag-icon">⠿</span>
						<span class="popout-title">${this.escapeHtml(username)}</span>
					</div>
					<div class="popout-controls">
						${!isLocal ? `
						<div class="popout-vol-wrap">
							<button class="popout-vol-mute-btn" type="button" title="Silenciar / Ativar som">${savedVol === 0 ? "🔇" : (savedVol < 50 ? "🔉" : "🔊")}</button>
							<input type="range" class="popout-vol-slider" min="0" max="100" value="${savedVol}" title="Volume: ${savedVol}%">
						</div>` : ""}
						<button type="button" class="popout-btn popout-btn-primary btn-back-to-app" title="Voltar para a janela principal do aplicativo">
							<span>⤢</span> Voltar ao App
						</button>
						<button type="button" class="popout-btn popout-btn-close btn-close-popout" title="Fechar janela e reanexar ao grid">✕</button>
					</div>
				</div>
			</div>
		`;

		const videoEl = doc.querySelector("video") as HTMLVideoElement;
		videoEl.srcObject = stream;
		for (const track of stream.getVideoTracks()) {
			track.contentHint = "detail";
		}
		videoEl.volume = savedVol / 100;
		videoEl.muted = isLocal || savedVol === 0;
		videoEl.onloadedmetadata = () => {
			videoEl.play().catch(() => {});
		};
		videoEl.play().catch(() => {});

		if (!isLocal) {
			const muteBtn = doc.querySelector(".popout-vol-mute-btn") as HTMLButtonElement;
			const slider = doc.querySelector(".popout-vol-slider") as HTMLInputElement;

			const updatePopoutVol = (vol: number) => {
				videoEl.volume = vol / 100;
				videoEl.muted = vol === 0;
				if (slider) slider.value = vol.toString();
				if (muteBtn) muteBtn.textContent = vol === 0 ? "🔇" : (vol < 50 ? "🔉" : "🔊");
				this.setSavedStreamVolume(streamId, vol);
			};

			slider?.addEventListener("input", (e) => {
				e.stopPropagation();
				const vol = parseInt(slider.value, 10) || 0;
				updatePopoutVol(vol);
			});

			muteBtn?.addEventListener("click", (e) => {
				e.stopPropagation();
				if (videoEl.volume > 0 && !videoEl.muted) {
					updatePopoutVol(0);
				} else {
					const prev = savedVol > 0 ? savedVol : 100;
					updatePopoutVol(prev);
				}
			});
		}

		// Botão Voltar ao App: foca na janela principal, maximiza a transmissão e fecha o popup
		doc.querySelector(".btn-back-to-app")?.addEventListener("click", () => {
			window.api?.focusMainWindow?.();
			try { popWin.close(); } catch {}
			this.activePopouts.delete(streamId);
			this.renderLiveStreamsGrid();
			const card = document.getElementById(`stream-card-${streamId}`);
			if (card) {
				this.maximizeStreamCard(`stream-card-${streamId}`, card);
			}
		});

		// Botão Fechar popout (reanexa ao aplicativo)
		doc.querySelector(".btn-close-popout")?.addEventListener("click", () => {
			this.reattachStream(streamId);
		});

		// Controle de exibição da barra de botões ao mover o mouse
		const toolbarEl = doc.querySelector(".popout-toolbar") as HTMLElement;
		let hideToolbarTimer: any = null;
		const showToolbar = () => {
			if (!toolbarEl) return;
			toolbarEl.classList.add("visible");
			if (hideToolbarTimer) clearTimeout(hideToolbarTimer);
			hideToolbarTimer = setTimeout(() => {
				try {
					if (!toolbarEl.matches(":hover")) {
						toolbarEl.classList.remove("visible");
					}
				} catch {
					toolbarEl.classList.remove("visible");
				}
			}, 2500);
		};

		doc.addEventListener("mousemove", showToolbar);
		doc.addEventListener("mouseenter", showToolbar);
		doc.addEventListener("click", showToolbar);

		// Arrastar a janela segurando no meio (no próprio vídeo)
		let isDraggingMiddle = false;
		let dragStartX = 0;
		let dragStartY = 0;
		let initialWinX = 0;
		let initialWinY = 0;
		let movedDist = 0;

		videoEl.addEventListener("mousedown", (e) => {
			if (e.button !== 0) return; // apenas botão esquerdo
			isDraggingMiddle = true;
			movedDist = 0;
			dragStartX = e.screenX;
			dragStartY = e.screenY;
			initialWinX = popWin.screenX;
			initialWinY = popWin.screenY;
			showToolbar();
		});

		doc.addEventListener("mousemove", (e) => {
			if (!isDraggingMiddle) return;
			const dx = e.screenX - dragStartX;
			const dy = e.screenY - dragStartY;
			movedDist = Math.hypot(dx, dy);
			if (movedDist > 2) {
				popWin.moveTo(initialWinX + dx, initialWinY + dy);
			}
		});

		const endMiddleDrag = () => {
			isDraggingMiddle = false;
		};
		doc.addEventListener("mouseup", endMiddleDrag);
		doc.addEventListener("mouseleave", endMiddleDrag);

		// Duplo clique no vídeo na popout entra/sai de fullscreen
		videoEl.addEventListener("dblclick", () => {
			if (movedDist > 5) return;
			try {
				if (!doc.fullscreenElement) {
					doc.documentElement.requestFullscreen().catch(() => {});
				} else {
					doc.exitFullscreen().catch(() => {});
				}
			} catch {}
		});

		// Ao fechar a janela pelo X nativo, restaura no grid do app
		let closedHandled = false;
		const onPopoutClose = () => {
			if (closedHandled) return;
			closedHandled = true;
			if (this.activePopouts.has(streamId)) {
				this.activePopouts.delete(streamId);
				this.renderLiveStreamsGrid();
			}
		};

		popWin.addEventListener("pagehide", onPopoutClose);
		popWin.addEventListener("beforeunload", onPopoutClose);

		// Watchdog periódico para garantir reanexo caso a janela seja fechada pelo sistema
		const pollClosed = setInterval(() => {
			if (popWin.closed) {
				clearInterval(pollClosed);
				onPopoutClose();
			}
		}, 400);

		// Bloqueia DevTools na janela pop-out
		this.blockDevToolsShortcuts(popWin);

		// Atualiza o grid do app principal para refletir que este card está em popout
		this.renderLiveStreamsGrid();
	}

	private reattachStream(streamId: string): void {
		const handle = this.activePopouts.get(streamId);
		if (handle) {
			this.activePopouts.delete(streamId);
			if (handle.win) {
				try { handle.win.close(); } catch {}
			}
			if (document.pictureInPictureElement) {
				document.exitPictureInPicture().catch(() => {});
			}
			this.renderLiveStreamsGrid();
		}
	}

	private closeStreamPopout(streamId: string): void {
		const handle = this.activePopouts.get(streamId);
		if (handle) {
			this.activePopouts.delete(streamId);
			if (handle.win) {
				try { handle.win.close(); } catch {}
			}
			if (document.pictureInPictureElement) {
				document.exitPictureInPicture().catch(() => {});
			}
		}
	}

	private closeAllStreamPopouts(): void {
		for (const [streamId, handle] of this.activePopouts) {
			try {
				if (handle.win) handle.win.close();
			} catch {}
		}
		if (document.pictureInPictureElement) {
			document.exitPictureInPicture().catch(() => {});
		}
		this.activePopouts.clear();
	}

	private fullscreenButtonHtml(): string {
		const isFs = !!document.fullscreenElement;
		return `<button type="button" class="stream-fullscreen-btn" title="${isFs ? "Sair da tela cheia" : "Tela cheia"}">
			<i data-lucide="${isFs ? "minimize" : "maximize"}"></i>
		</button>`;
	}

	private bindFullscreenButton(cardEl: HTMLElement, cardId: string): void {
		cardEl.querySelector(".stream-fullscreen-btn")?.addEventListener("click", (e) => {
			e.stopPropagation();
			this.toggleStreamFullscreen(cardId, cardEl);
		});
	}

	/**
	 * Tela cheia de verdade (monitor inteiro): maximiza a transmissão e coloca a área de
	 * transmissões em fullscreen, mantendo a pílula de controles (que se esconde sozinha).
	 */
	private toggleStreamFullscreen(cardId: string, cardEl: HTMLElement): void {
		if (document.fullscreenElement) {
			document.exitFullscreen().catch(() => {});
			return;
		}
		if (this.maximizedStreamId !== cardId) this.maximizeStreamCard(cardId, cardEl);
		document.querySelector<HTMLElement>(".right-section")?.requestFullscreen().catch((err) => {
			console.warn("[App] Não foi possível entrar em tela cheia:", err);
		});
	}

	/** Atualiza o ícone dos botões de tela cheia quando o estado muda (inclusive via Esc) */
	private setupFullscreenSync(): void {
		document.addEventListener("fullscreenchange", () => {
			const isFs = !!document.fullscreenElement;
			document.querySelectorAll<HTMLElement>(".stream-fullscreen-btn").forEach((btn) => {
				btn.title = isFs ? "Sair da tela cheia" : "Tela cheia";
				btn.innerHTML = `<i data-lucide="${isFs ? "minimize" : "maximize"}"></i>`;
			});
			this.refreshIcons();
		});
	}

	private maximizeStreamCard(cardId: string, cardEl: HTMLElement): void {
		this.maximizedStreamId = cardId;

		const gridEl = document.getElementById("live-streams-grid");
		const rightSectionEl = document.querySelector(".right-section");

		if (rightSectionEl) rightSectionEl.classList.add("maximized-active");
		if (gridEl) gridEl.classList.add("maximized-active");

		gridEl?.querySelectorAll<HTMLElement>(".stream-card").forEach((c) => {
			const previewWrapEl = c.querySelector(".stream-card-preview-wrap");
			const videoEl = c.querySelector("video");

			if (c === cardEl) {
				c.classList.add("maximized");
				c.style.display = "";
				if (previewWrapEl) previewWrapEl.classList.add("hidden");
				if (videoEl) {
					videoEl.classList.remove("hidden");
					const isLocal = cardId === "local-preview" || cardId === "stream-card-local";
					if (isLocal) {
						videoEl.muted = true;
					} else {
						const peerId = cardId.replace("stream-card-", "");
						const savedVol = this.getSavedStreamVolume(peerId);
						videoEl.volume = savedVol / 100;
						videoEl.muted = savedVol === 0;
					}
					videoEl.play().catch(() => { });
				}
			} else {
				c.style.display = "none";
				if (videoEl) videoEl.muted = true;
			}
		});
	}

	private restoreGridMode(): void {
		this.maximizedStreamId = null;
		if (document.fullscreenElement) document.exitFullscreen().catch(() => {});

		const gridEl = document.getElementById("live-streams-grid");
		const rightSectionEl = document.querySelector(".right-section");

		if (rightSectionEl) rightSectionEl.classList.remove("maximized-active");
		if (gridEl) gridEl.classList.remove("maximized-active");

		gridEl?.querySelectorAll<HTMLElement>(".stream-card").forEach((c) => {
			c.classList.remove("maximized");
			c.style.display = "";
			const previewWrapEl = c.querySelector(".stream-card-preview-wrap");
			const videoEl = c.querySelector("video");

			if (videoEl) {
				videoEl.muted = true; // Garante que o áudio seja silenciado ao voltar ao grid
				videoEl.classList.remove("hidden");
				videoEl.play().catch(() => {});
			}
			if (previewWrapEl) previewWrapEl.classList.remove("hidden");
		});
	}

	private setupSubTabs(): void {
		const tabWindows = document.getElementById("tab-windows");
		const tabScreens = document.getElementById("tab-screens");
		const tabCameras = document.getElementById("tab-cameras");

		if (this.platformInfo.isWayland) {
			tabWindows?.closest<HTMLElement>(".sub-tabs-container")?.classList.add("hidden");
			return;
		}

		const setTab = (filter: SourceType, activeTab: HTMLElement | null) => {
			[tabWindows, tabScreens, tabCameras].forEach((t) => t?.classList.remove("active"));
			activeTab?.classList.add("active");
			this.leftSourcePicker?.setFilter(filter);
			this.mainSourcePicker?.setFilter(filter);
			this.refreshIcons();
		};

		tabWindows?.addEventListener("click", () => setTab("window", tabWindows));
		tabScreens?.addEventListener("click", () => setTab("screen", tabScreens));
		tabCameras?.addEventListener("click", () => setTab("camera", tabCameras));
	}

	private setupSourcePicker(): void {
		const leftGrid = document.getElementById("sources-panel-grid");
		const mainGrid = document.getElementById("sources-grid");
		const btnRefresh = document.getElementById("btn-refresh-sources");

		if (leftGrid) {
			this.leftSourcePicker = new SourcePicker(leftGrid, async (source) => {
				await this.onSourceSelected(source);
				this.mainSourcePicker?.setSelectedSourceById?.(source.id);

				// Apenas seleciona a fonte para permitir navegar pelas opções. O usuário confirma no botão do rodapé ou duplo-clique.
				const btnConfirm = document.getElementById("btn-confirm-source-picker") as HTMLButtonElement | null;
				if (btnConfirm) btnConfirm.disabled = false;
			});
		}

		if (mainGrid) {
			this.mainSourcePicker = new SourcePicker(mainGrid, (source) => {
				this.onSourceSelected(source);
				this.leftSourcePicker?.setSelectedSourceById?.(source.id);
			});
		}

		btnRefresh?.addEventListener("click", () => this.refreshSources());

		if (this.platformInfo.isWayland) {
			const pick = () => void this.pickSourceWithSystemPicker();
			this.leftSourcePicker?.setSystemPickerAction(pick);
			this.mainSourcePicker?.setSystemPickerAction(pick);
		}
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  USERS PANEL (Exibe todos, inclusive Você)
	// ------------------------------------------------------------------------------------------------------------------------------
	private async refreshUsersList(): Promise<boolean> {
		return this.withRefreshSpinner("btn-refresh-users", () => this.refreshUsersListNow());
	}

	private async refreshUsersListNow(): Promise<boolean> {
		const listEl = document.getElementById("users-list");
		if (!listEl) return true;

		const users = await getOnlineUsers();
		if (users === null) {
			// Falha na API: mantém a última lista válida na tela
			if (!this.usersLoaded) {
				listEl.innerHTML = `
				<div class="users-empty">
					<i data-lucide="wifi-off"></i>
					<span>Não foi possível carregar os usuários. Tentando novamente...</span>
				</div>`;
				this.refreshIcons();
			}
			return false;
		}
		this.usersLoaded = true;
		this.onlineUsers = users;
		this.renderUsersList();
		return true;
	}

	/**
	 * Usuários exibidos no painel: dentro de uma sala, só os membros online dela;
	 * fora de sala, todos os online.
	 */
	private getVisibleUsers(): ShiroUser[] {
		const room = this.currentRoom;
		if (!room || !Array.isArray(room.members)) return [];

		const memberKeys = new Set<string>();
		for (const m of room.members as any[]) {
			if (typeof m === "string") memberKeys.add(m);
			else {
				const id = m?.id || m?.userId;
				const name = m?.username || m?.name;
				if (id) memberKeys.add(id);
				if (name) memberKeys.add(name);
			}
		}
		const selfId = getUser()?.id;
		return this.onlineUsers.filter((u) => u.id === selfId || memberKeys.has(u.id) || memberKeys.has(u.username));
	}

	private renderUsersList(): void {
		const listEl = document.getElementById("users-list");
		if (!listEl || !this.usersLoaded) return;

		const titleEl = document.getElementById("users-panel-title");
		if (titleEl) titleEl.textContent = "Membros na sala";

		const users = this.getVisibleUsers();
		this.chatManager.setRoomMembers(
			users.map((u) => ({
				id: u.id,
				username: u.username,
				nickname: u.nickname,
				avatar: u.avatar,
			})),
		);
		// Visitantes (navegador) aparecem só na lista da sala, nunca na lista global
		const guests = this.currentRoom?.guests ?? [];
		const currentUser = getUser();

		const countBadge = document.getElementById("room-users-count-badge");
		if (countBadge) {
			countBadge.textContent = String(users.length + guests.length);
		}

		// Evita re-renderizar (e fechar o mini perfil) quando nada visível mudou
		const renderKey = JSON.stringify([
			this.currentRoom?.roomId ?? null,
			users.map((u) => [u.id, u.username, u.nickname, u.avatar]),
			guests.map((g) => [g.id, g.name]),
		]);
		if (renderKey === this.lastUsersRenderKey) return;
		this.lastUsersRenderKey = renderKey;

		if (users.length === 0 && guests.length === 0) {
			listEl.innerHTML = `
				<div class="users-empty">
					<i data-lucide="wifi-off"></i>
					<span>${this.currentRoom ? "Ninguém online nesta sala" : "Nenhum usuário online"}</span>
				</div>`;
			this.refreshIcons();
			return;
		}

		listEl.innerHTML = users
			.map((u) => {
				const isSelf = u.id === currentUser?.id;
				const isSelected = this.selectedTargetUserId === u.id;
				const displayName = u.nickname ? this.escapeHtml(u.nickname) : this.escapeHtml(u.username);
				const subText = u.nickname ? `@${this.escapeHtml(u.username)} • ID: ${u.id}` : `ID: ${u.id}`;
				const initial = (u.nickname || u.username)[0].toUpperCase();

				const avatarHtml = u.avatar && u.avatar.trim().startsWith("http")
					? `<img src="${this.escapeHtml(u.avatar.trim())}" alt="${displayName}" onerror="this.remove(); this.parentElement.textContent='${initial}';" />`
					: initial;

				return `
			<div class="user-card ${isSelected ? "selected" : ""} ${isSelf ? "self-user" : ""}" data-user-id="${u.id}" data-username="${u.username}">
				<div class="user-card-avatar-wrapper">
					<div class="user-card-avatar">
						${avatarHtml}
					</div>
					<div class="user-card-status-dot" title="Online"></div>
				</div>
				<div class="user-card-info">
					<span class="user-card-name">${displayName} ${isSelf ? '<span class="user-self-tag">você</span>' : ""}</span>
					<span class="user-card-id">${subText}</span>
				</div>
			</div>`;
			})
			.join("") +
			Array.from(new Map(guests.map((g) => [g.id, g])).values())
				.map(
					(g) => `
			<div class="user-card guest-user-card" data-guest-id="${this.escapeHtml(g.id)}" title="Assistindo pelo navegador como visitante">
				<div class="user-card-avatar-wrapper">
					<div class="user-card-avatar guest-user-avatar"><i data-lucide="eye"></i></div>
					<div class="user-card-status-dot"></div>
				</div>
				<div class="user-card-info">
					<span class="user-card-name">${this.escapeHtml(g.name)} <span class="user-guest-tag">visitante</span></span>
					<span class="user-card-id">Assistindo pelo navegador</span>
				</div>
			</div>`,
				)
				.join("");

		listEl.querySelectorAll<HTMLElement>(".user-card[data-user-id]").forEach((card) => {
			card.addEventListener("click", () => {
				const userId = card.dataset.userId;
				if (this.activeMiniProfileUserId === userId) {
					this.hideUserMiniProfile();
					return;
				}
				listEl.querySelectorAll(".user-card").forEach((c) => c.classList.remove("selected"));
				card.classList.add("selected");
				const userObj = this.onlineUsers.find((u) => u.id === userId) || (currentUser?.id === userId ? currentUser : null);
				if (userObj) {
					this.showUserMiniProfile(userObj, card);
				}
			});
		});

		this.refreshIcons();
	}

	private escapeHtml(str: string): string {
		return str.replace(/[&<>"']/g, (c) => ({
			"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
		}[c] ?? c));
	}

	private async onSourceSelected(source: WindowSource): Promise<void> {
		console.log(`[App] Fonte selecionada: ${source.name} (ID: ${source.id})`);
		this.selectedSourceIndex = this.allSources.findIndex((s) => s.id === source.id);

		this.leftSourcePicker?.setSelectedSourceById?.(source.id);
		this.mainSourcePicker?.setSelectedSourceById?.(source.id);

		this.checkCanStartStream();

		const quality = this.getQualityOptions();

		try {
			if (this.previewStream) {
				this.previewStream.getTracks().forEach((t) => t.stop());
			}

			let stream: MediaStream;
			if (source.sourceType === "camera") {
				const videoConstraints: MediaTrackConstraints = {
					width: { ideal: quality.width },
					height: { ideal: quality.height },
					frameRate: { ideal: quality.fps, max: quality.fps },
				};
				if (source.id && !source.id.startsWith("camera-")) {
					videoConstraints.deviceId = { ideal: source.id };
				}
				stream = await navigator.mediaDevices.getUserMedia({
					audio: false,
					video: videoConstraints,
				});
			} else {
				stream = await (navigator.mediaDevices as any).getUserMedia({
					audio: false,
					video: {
						mandatory: {
							chromeMediaSource: "desktop",
							chromeMediaSourceId: source.id,
							minWidth: quality.width,
							maxWidth: quality.width,
							minHeight: quality.height,
							maxHeight: quality.height,
							minFrameRate: Math.min(30, quality.fps),
							maxFrameRate: quality.fps,
						},
					},
				});
			}

			this.previewStream = stream;
			this.currentVideoTrack = stream.getVideoTracks()[0];
			const capturedTrack = this.currentVideoTrack;
			// "ended" só dispara quando a fonte some (janela fechada/recriada), não em track.stop()
			capturedTrack?.addEventListener("ended", () => void this.onCaptureEnded(capturedTrack, source));

			if (this.currentVideoTrack && "contentHint" in this.currentVideoTrack) {
				(this.currentVideoTrack as any).contentHint = source.sourceType === "camera" ? "motion" : "detail";
			}

			if (this.p2pManager?.getIsStreaming() && this.currentVideoTrack) {
				console.log("[App] Trocando fonte de transmissão em tempo real...");

				const audioMode = this.getSelectedAudioMode();
				if (source.sourceType !== "camera" && audioMode === "process" && window.api?.startAudioCapture) {
					await window.api.startAudioCapture({
						mode: "process",
						targetPid: source.pid,
						targetProcessName: source.processName,
					});
				}

				let audioTrack = this.audioPipeline.getAudioTrack();
				if (source.sourceType === "camera" && audioMode !== "disabled") {
					try {
						const micStream = await navigator.mediaDevices.getUserMedia({
							audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
							video: false,
						});
						const micTrack = micStream.getAudioTracks()[0];
						if (micTrack) audioTrack = micTrack;
					} catch (micErr) {
						console.warn("[App] Microfone para câmera indisponível:", micErr);
					}
				}
				if (!audioTrack && audioMode !== "disabled") {
					audioTrack = this.audioPipeline.initialize();
				}

				const liveTracks: MediaStreamTrack[] = [this.currentVideoTrack];
				if (audioTrack) liveTracks.push(audioTrack);
				const liveStream = new MediaStream(liveTracks);

				this.p2pManager.setLocalStream(liveStream);
			}

			this.renderLiveStreamsGrid();
		} catch (err) {
			console.error("[App] Erro ao selecionar/trocar fonte:", err);
		}
	}


	/**
	 * A captura terminou sozinha (ex.: a janela transmitida foi fechada ou o jogo reiniciou).
	 * Tenta recapturar a mesma fonte uma vez; se não der, encerra a transmissão em vez de
	 * deixar quem assiste vendo uma imagem congelada.
	 */
	private async onCaptureEnded(track: MediaStreamTrack, source: WindowSource): Promise<void> {
		if (track !== this.currentVideoTrack) return; // já foi substituída de propósito
		console.warn(`[App] A captura de "${source.name}" terminou inesperadamente.`);
		this.currentVideoTrack = null;
		if (!this.p2pManager?.getIsStreaming()) return;

		if (!this.platformInfo.isWayland) {
			await this.onSourceSelected(source);
			const recovered = this.currentVideoTrack as MediaStreamTrack | null;
			if (recovered && recovered.readyState === "live") {
				console.log("[App] Captura recuperada, transmissão continua.");
				return;
			}
		}

		await this.stopStreaming();
		const notice = {
			title: "Transmissão encerrada",
			message: `A captura de "${source.name}" foi interrompida (a janela pode ter sido fechada). Escolha a fonte de novo para voltar a transmitir.`,
			type: "warning" as const,
		};
		this.addSystemNotice(notice);
		this.showSystemNoticeToast({ id: `capture-ended-${Date.now()}`, date: "Agora", ...notice });
	}

	private sourcePickerMode: "start" | "change" = "start";

	private openSourcePickerModal(mode: "start" | "change" = "start"): void {
		this.sourcePickerMode = mode;
		const modal = document.getElementById("modal-source-picker");
		if (!modal) return;

		const title = document.getElementById("modal-source-picker-title");
		const confirmBtn = document.getElementById("btn-confirm-source-picker") as HTMLButtonElement | null;
		const confirmLabel = document.getElementById("btn-confirm-source-label");

		if (title) {
			title.innerHTML = mode === "change"
				? `<i data-lucide="layers" class="text-purple"></i> Trocar Fonte de Transmissão`
				: `<i data-lucide="layers" class="text-purple"></i> Selecione o que deseja transmitir`;
		}
		if (confirmLabel) {
			confirmLabel.textContent = mode === "change" ? "Trocar Fonte" : "Iniciar Transmissão";
		}

		modal.classList.remove("hidden");
		void this.refreshSources();

		const sel = this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource();
		if (confirmBtn) {
			confirmBtn.disabled = !sel && !this.platformInfo.isWayland;
		}
		this.refreshIcons();
	}

	private setupSourcePickerModal(): void {
		const modal = document.getElementById("modal-source-picker");
		const btnClose = document.getElementById("btn-close-source-picker");
		const btnCancel = document.getElementById("btn-cancel-source-picker");
		const btnConfirm = document.getElementById("btn-confirm-source-picker") as HTMLButtonElement | null;

		const closeModal = () => {
			modal?.classList.add("hidden");
		};

		btnClose?.addEventListener("click", closeModal);
		btnCancel?.addEventListener("click", closeModal);

		modal?.addEventListener("click", (e) => {
			if (e.target === modal) closeModal();
		});

		btnConfirm?.addEventListener("click", async () => {
			closeModal();
			if (this.sourcePickerMode === "start") {
				await this.startStreaming();
			} else {
				this.showSystemNoticeToast({
					id: `change-source-${Date.now()}`,
					date: "Agora",
					title: "Fonte alterada",
					message: "A nova fonte de captura já está sendo transmitida.",
					type: "info",
				});
			}
		});

		const grid = document.getElementById("sources-panel-grid");
		grid?.addEventListener("dblclick", (e) => {
			const card = (e.target as HTMLElement).closest(".source-card");
			if (card && btnConfirm && !btnConfirm.disabled) {
				btnConfirm.click();
			}
		});
	}

	private checkCanStartStream(): void {
		const btnStart = document.getElementById("btn-start-stream") as HTMLButtonElement | null;
		if (!btnStart) return;

		// Permite abrir o seletor de fontes se o usuário estiver em uma sala e tiver permissão
		if (this.currentRoom) {
			if (this.currentRoom.myPermissions?.canStream === false) {
				btnStart.disabled = true;
				btnStart.title = "Você não tem permissão para transmitir nesta sala";
				return;
			}
			btnStart.disabled = false;
			btnStart.title = "Escolha uma tela ou janela e inicie sua transmissão";
		} else {
			btnStart.disabled = true;
			btnStart.title = "Entre em uma sala para transmitir sua tela";
		}
	}

	private createCameraThumbnailSvg(): string {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180" fill="none">
			<rect width="320" height="180" rx="8" fill="#0d0f17"/>
			<circle cx="160" cy="90" r="38" fill="#7c3aed" fill-opacity="0.14" stroke="#a855f7" stroke-width="1.8"/>
			<g transform="translate(142 72) scale(1.5)" stroke="#c084fc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
				<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
				<circle cx="12" cy="13" r="3"/>
			</g>
		</svg>`;
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	}

	private async refreshSourcesIfActive(): Promise<void> {
		if (document.hidden) return;
		const modal = document.getElementById("modal-source-picker");
		const isSourcesActive = modal && !modal.classList.contains("hidden");
		if (!isSourcesActive && this.allSources.length > 0) return;
		await this.refreshSources();
	}

	private async refreshSources(): Promise<void> {
		return this.withRefreshSpinner("btn-refresh-sources", () => this.refreshSourcesNow());
	}

	private async refreshSourcesNow(): Promise<void> {
		if (!window.api?.getAvailableSources) return;
		if (this.platformInfo.isWayland) {
			// Só re-renderiza a fonte já escolhida; escolher outra é pelo card "Trocar tela ou janela"
			this.leftSourcePicker?.setSources(this.allSources);
			this.mainSourcePicker?.setSources(this.allSources);
			this.checkCanStartStream();
			return;
		}
		const sources = await window.api.getAvailableSources();

		// Enumera câmeras conectadas
		const cameraSources: WindowSource[] = [];
		try {
			if (navigator.mediaDevices?.enumerateDevices) {
				const devices = await navigator.mediaDevices.enumerateDevices();
				const videoDevices = devices.filter((d) => d.kind === "videoinput");
				videoDevices.forEach((dev, idx) => {
					const label = dev.label && dev.label.trim() ? dev.label : `Câmera ${idx + 1}`;
					cameraSources.push({
						id: dev.deviceId || `camera-${idx}`,
						name: label,
						sourceType: "camera",
						pid: 0,
						hwnd: 0,
						processName: "Câmera",
						thumbnailUrl: this.createCameraThumbnailSvg(),
					});
				});
			}
		} catch (camErr) {
			console.warn("[App] Não foi possível enumerar câmeras:", camErr);
		}

		this.allSources = [...sources, ...cameraSources];
		this.leftSourcePicker?.setSources(this.allSources);
		this.mainSourcePicker?.setSources(this.allSources);

		const selected = this.leftSourcePicker?.getSelectedSource();
		if (selected) {
			this.selectedSourceIndex = sources.findIndex((s) => s.id === selected.id);
		}

		this.checkCanStartStream();
		this.refreshIcons();

		if (window.api.reportSources) {
			window.api.reportSources(
				sources.map((s) => ({
					id: s.id,
					name: s.name,
					processName: s.processName,
					sourceType: s.sourceType,
					thumbnailUrl: s.thumbnailUrl,
				})),
				this.selectedSourceIndex,
			);
		}
	}

	private setupStreamButtons(): void {
		document.getElementById("btn-start-stream")?.addEventListener("click", () => {
			if (!this.currentRoom) {
				void this.showAlert("Entre em uma sala antes de transmitir.");
				return;
			}
			this.openSourcePickerModal("start");
		});

		document.getElementById("btn-change-source")?.addEventListener("click", () => {
			this.openSourcePickerModal("change");
		});

		document.getElementById("btn-stop-stream")?.addEventListener("click", () => this.stopStreaming());

		this.setupSourcePickerModal();
	}

	private async startStreaming(): Promise<void> {
		if (this.platformInfo.isWayland && (!this.currentVideoTrack || this.currentVideoTrack.readyState === "ended")) {
			// A captura anterior (se houver) terminou junto com a sessão do portal: escolhe de novo
			this.currentVideoTrack = null;
			const picked = await this.pickSourceWithSystemPicker();
			if (!picked) return; // usuário cancelou o seletor
		}
		let selectedSource = this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource();
		if (!selectedSource && this.allSources.length > 0) {
			selectedSource = this.allSources[0];
			this.leftSourcePicker?.setSelectedSource(selectedSource);
			this.mainSourcePicker?.setSelectedSource(selectedSource);
		}
		if (!selectedSource) {
			void this.showAlert("Selecione uma fonte de vídeo antes de iniciar a transmissão.");
			return;
		}

		if (!this.currentVideoTrack) {
			await this.onSourceSelected(selectedSource);
		}

		if (!this.currentVideoTrack) {
			void this.showAlert("Não foi possível capturar a fonte selecionada.");
			return;
		}

		console.log("[App] Iniciando transmissão...");
		let audioTrack: MediaStreamTrack | null = null;
		const audioMode = this.getSelectedAudioMode();

		if (audioMode !== "disabled") {
			const activeSource = this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource();

			if (activeSource?.sourceType === "camera") {
				try {
					const micStream = await navigator.mediaDevices.getUserMedia({
						audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
						video: false,
					});
					const micTrack = micStream.getAudioTracks()[0];
					if (micTrack) audioTrack = micTrack;
				} catch (micErr) {
					console.warn("[App] Microfone para câmera indisponível:", micErr);
				}
			}

			if (!audioTrack) {
				if (window.api?.startAudioCapture) {
					const audioStatus = await window.api.startAudioCapture({
						mode: activeSource?.sourceType === "camera" ? "system" : audioMode,
						targetPid: activeSource?.pid,
						targetProcessName: activeSource?.processName,
					});
					console.log("[App] Audio status:", audioStatus);
				}

				audioTrack = this.audioPipeline.initialize();
			}
			const analyser = this.audioPipeline.getAnalyser();
			if (analyser) {
				this.audioVisualizer.start(analyser);
				const vuStatus = document.getElementById("vu-status-text");
				if (vuStatus) {
					vuStatus.innerText = activeSource?.sourceType === "camera" && audioTrack ? "Recebendo microfone" : "Recebendo áudio nativo";
					vuStatus.style.color = "#10b981";
				}
			}
		}

		const tracks: MediaStreamTrack[] = [this.currentVideoTrack];
		if (audioTrack) tracks.push(audioTrack);
		const stream = new MediaStream(tracks);
		this.p2pManager?.setVideoBitrate(this.getQualityOptions().bitrateKbps);
		this.p2pManager?.setLocalStream(stream);
		this.p2pManager?.setIsStreaming(true);

		setStreamStatus(true, "AO VIVO");
		if (window.api) window.api.reportStreamShareState(true);
		this.syncDiscordPresence();

		document.getElementById("btn-start-stream")?.classList.add("hidden");
		document.getElementById("btn-stop-stream")?.classList.remove("hidden");
		document.getElementById("btn-change-source")?.classList.remove("hidden");

		this.renderLiveStreamsGrid();

		try {
			if (this.currentRoom) {
				await notifyRoomStream(this.currentRoom.roomId, "start");
				// Dispara renegociação com todos os outros membros e visitantes presentes para enviar o feed de vídeo na hora (0ms)
				const myId = getUser()?.id;
				const targetPeers = new Set<string>();
				for (const m of this.currentRoom.members ?? []) {
					const memberUser = this.onlineUsers.find((u) => u.username === m || u.id === m);
					const targetId = memberUser?.id || m;
					if (targetId && targetId !== myId) targetPeers.add(targetId);
				}
				for (const g of this.currentRoom.guests ?? []) {
					if (g.id && g.id !== myId) targetPeers.add(g.id);
				}
				for (const connectedPeer of this.p2pManager?.getConnectedPeers() ?? []) {
					if (connectedPeer && connectedPeer !== myId) targetPeers.add(connectedPeer);
				}
				for (const targetId of targetPeers) {
					if (this.p2pManager?.hasPeerConnection(targetId)) {
						void this.p2pManager?.renegotiate(targetId, false);
					}
				}
			}
		} catch (err: any) {
			console.error("[App] Erro ao notificar sala:", err);
			void this.showAlert(`Erro ao iniciar transmissão na sala: ${err.message}`);
			setStreamStatus(false, "Erro ao Conectar");
			this.stopStreaming();
		}
	}

	private getSavedStreamVolume(userId: string): number {
		try {
			const val = localStorage.getItem(`shiro_stream_volume_${userId}`);
			if (val !== null) {
				const parsed = parseInt(val, 10);
				if (!isNaN(parsed)) return Math.min(100, Math.max(0, parsed));
			}
		} catch {}
		return 100;
	}

	private setSavedStreamVolume(userId: string, volume: number): void {
		try {
			localStorage.setItem(`shiro_stream_volume_${userId}`, volume.toString());
		} catch {}
	}

	private async stopStreaming(): Promise<void> {
		console.log("[App] Parando transmissão...");
		this.closeStreamPopout("local-preview");
		this.p2pManager?.stopLocalStream();
		this.audioPipeline.stop();
		this.audioVisualizer.stop();

		if (this.currentRoom) {
			const myId = getUser()?.id;
			const myUsername = getUser()?.username;
			this.currentRoom.activeStreams = (this.currentRoom.activeStreams || []).filter(
				(s) => s.userId !== myId && s.username !== myUsername,
			);
			await notifyRoomStream(this.currentRoom.roomId, "stop");
		}

		if (this.previewStream) {
			this.previewStream.getTracks().forEach((t) => t.stop());
			this.previewStream = null;
			this.currentVideoTrack = null;
		}

		if (this.maximizedStreamId === "local-preview" || this.maximizedStreamId === "stream-card-local") {
			this.restoreGridMode();
		}

		const vuStatus = document.getElementById("vu-status-text");
		if (vuStatus) {
			vuStatus.innerText = "Aguardando som...";
			vuStatus.style.color = "";
		}

		if (window.api) window.api.stopAudioCapture();
		if (window.api) window.api.reportStreamShareState(false);
		this.syncDiscordPresence();

		const isWatchingRemote = this.remoteStreams.size > 0;
		setStreamStatus(isWatchingRemote, isWatchingRemote ? "Assistindo" : "Desconectado");

		document.getElementById("btn-start-stream")?.classList.remove("hidden");
		document.getElementById("btn-stop-stream")?.classList.add("hidden");
		document.getElementById("btn-change-source")?.classList.add("hidden");

		this.renderLiveStreamsGrid();
	}


	private setupLogout(): void {
		document.getElementById("btn-logout")?.addEventListener("click", async () => {
			if (this.currentRoom) {
				if (this.p2pManager?.getIsStreaming()) {
					await notifyRoomStream(this.currentRoom.roomId, "stop");
				}
				await leaveRoom(this.currentRoom.roomId);
				this.currentRoom = null;
			}
			if (this.p2pManager) {
				this.p2pManager.destroy();
				this.p2pManager = null;
			}
			this.remoteStreams.clear();
			this.updateCurrentRoomBanner();
			this.audioPipeline.stop();
			this.stopPolling();
			(window.api as any)?.stopSseSignaling?.();
			this.serverSupportsEvents = false;
			this.serverEventsHelloCount = 0;

			this.tutorial?.stop(false);
			document.getElementById("modal-tutorial-welcome")?.classList.add("hidden");
			this.mainViewReady = false;
			logout();
			this.showLoginView(checkSavedSession());
		});
	}

	private getQualityOptions(): StreamQualityOptions {
		const selectRes = (document.getElementById("select-resolution") as HTMLSelectElement)?.value || "1080p";
		const selectFps = parseInt((document.getElementById("select-fps") as HTMLSelectElement)?.value || "60", 10);

		const resMap: Record<string, { width: number; height: number }> = {
			"1080p": { width: 1920, height: 1080 },
			"720p": { width: 1280, height: 720 },
			"1440p": { width: 2560, height: 1440 },
			"4k": { width: 3840, height: 2160 },
			"480p": { width: 854, height: 480 },
		};

		const dim = resMap[selectRes] || { width: 1920, height: 1080 };

		return {
			resolution: selectRes as any,
			width: dim.width,
			height: dim.height,
			fps: selectFps,
			bitrateKbps: parseInt((document.getElementById("select-bitrate") as HTMLSelectElement)?.value || "4500", 10),
			degradationPreference: "maintain-framerate",
		};
	}

	private getSelectedAudioMode(): AudioCaptureMode {
		const selected = document.querySelector('input[name="audioMode"]:checked') as HTMLInputElement | null;
		return (selected?.value as AudioCaptureMode) || "process";
	}

	private setupAudioRadioListeners(): void {
		document.querySelectorAll(".radio-card").forEach((card) => {
			card.addEventListener("click", async () => {
				document.querySelectorAll(".radio-card").forEach((c) => c.classList.remove("active"));
				card.classList.add("active");
				const input = card.querySelector('input[type="radio"]') as HTMLInputElement | null;
				if (input) input.checked = true;

				if (window.api?.reportAudioMode) {
					window.api.reportAudioMode(this.getSelectedAudioMode());
				}
			});
		});
	}

	private setupQualityChangeListeners(): void {
		const value = (id: string) => (document.getElementById(id) as HTMLSelectElement | null)?.value ?? "";

		// Resolução/FPS exigem recapturar a fonte; bitrate é aplicado direto nas conexões
		const recaptureSource = async () => {
			if (this.platformInfo.isWayland) {
				const track = this.currentVideoTrack;
				if (track && track.readyState === "live") {
					const q = this.getQualityOptions();
					await track
						.applyConstraints({ width: { ideal: q.width }, height: { ideal: q.height }, frameRate: { ideal: q.fps } })
						.catch((err) => console.warn("[App] Não foi possível ajustar a qualidade da captura:", err));
				}
				return;
			}
			const selected = this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource();
			if (selected) await this.onSourceSelected(selected);
		};
		const applyBitrate = () => this.p2pManager?.setVideoBitrate(this.getQualityOptions().bitrateKbps);

		const save = () => {
			try {
				localStorage.setItem(
					STREAM_QUALITY_STORAGE_KEY,
					JSON.stringify({ preset: value("select-preset"), resolution: value("select-resolution"), fps: value("select-fps"), bitrate: value("select-bitrate") }),
				);
			} catch {}
		};

		// Marca o preset que corresponde à combinação atual, ou "Personalizado"
		const syncPresetFromFields = () => {
			const match = Object.entries(STREAM_PRESETS).find(
				([, p]) => p.resolution === value("select-resolution") && p.fps === value("select-fps") && p.bitrate === value("select-bitrate"),
			);
			this.setCustomSelectValue("select-preset", match ? match[0] : "custom");
		};

		// Restaura a última escolha
		try {
			const saved = JSON.parse(localStorage.getItem(STREAM_QUALITY_STORAGE_KEY) || "null");
			if (saved) {
				if (saved.resolution) this.setCustomSelectValue("select-resolution", saved.resolution);
				if (saved.fps) this.setCustomSelectValue("select-fps", saved.fps);
				if (saved.bitrate) this.setCustomSelectValue("select-bitrate", saved.bitrate);
				syncPresetFromFields();
			}
		} catch {}

		document.getElementById("select-preset")?.addEventListener("change", async () => {
			const preset = STREAM_PRESETS[value("select-preset")];
			if (!preset) {
				save(); // "Personalizado": mantém os campos como estão
				return;
			}
			const trackChanged = preset.resolution !== value("select-resolution") || preset.fps !== value("select-fps");
			this.setCustomSelectValue("select-resolution", preset.resolution);
			this.setCustomSelectValue("select-fps", preset.fps);
			this.setCustomSelectValue("select-bitrate", preset.bitrate);
			save();
			applyBitrate();
			if (trackChanged) await recaptureSource();
		});

		for (const id of ["select-resolution", "select-fps"]) {
			document.getElementById(id)?.addEventListener("change", async () => {
				syncPresetFromFields();
				save();
				await recaptureSource();
			});
		}
		document.getElementById("select-bitrate")?.addEventListener("change", () => {
			syncPresetFromFields();
			save();
			applyBitrate();
		});
	}

	private setupPopoverToggles(): void {
		const btnSettings = document.getElementById("btn-toggle-settings");
		const btnCloseSettings = document.getElementById("btn-close-settings");
		const settingsPopover = document.getElementById("settings-popover");

		const btnAudio = document.getElementById("btn-toggle-audio");
		const btnCloseAudio = document.getElementById("btn-close-audio");
		const audioPopover = document.getElementById("audio-popover");

		/**
		 * Posiciona o popover logo acima do botão que o abriu, alinhado pela direita.
		 * A barra de controles muda de lugar (rodapé normal × pílula flutuante na tela
		 * maximizada), então a posição fixa no CSS deixava o popover longe do botão.
		 */
		const positionPopover = (popover: HTMLElement | null, button: HTMLElement | null) => {
			if (!popover || !button || popover.classList.contains("hidden")) return;
			const container = popover.offsetParent as HTMLElement | null;
			if (!container) return;
			const cr = container.getBoundingClientRect();
			const br = button.getBoundingClientRect();
			// A distância vertical conta a partir da barra (a pílula tem padding em volta dos botões)
			const barTop = (button.closest(".bottom-controls-bar") ?? button).getBoundingClientRect().top;
			const GAP = 10;
			const MARGIN = 8;
			const maxRight = Math.max(MARGIN, cr.width - popover.offsetWidth - MARGIN);
			const right = Math.min(Math.max(MARGIN, cr.right - br.right), maxRight);
			popover.style.right = `${Math.round(right)}px`;
			popover.style.bottom = `${Math.round(cr.bottom - barTop + GAP)}px`;
		};
		const repositionOpenPopovers = () => {
			positionPopover(settingsPopover, btnSettings);
			positionPopover(audioPopover, btnAudio);
		};
		window.addEventListener("resize", repositionOpenPopovers);
		// Maximizar/restaurar a transmissão move a barra de controles
		const rightSection = document.querySelector(".right-section");
		if (rightSection) {
			new MutationObserver(() => {
				repositionOpenPopovers();
				// A pílula flutuante anima (transition 0.25s): reposiciona de novo ao fim
				setTimeout(repositionOpenPopovers, 300);
			}).observe(rightSection, { attributes: true, attributeFilter: ["class"] });
		}

		btnSettings?.addEventListener("click", (e) => {
			e.stopPropagation();
			audioPopover?.classList.add("hidden");
			btnAudio?.classList.remove("active");
			const hidden = settingsPopover?.classList.toggle("hidden");
			btnSettings.classList.toggle("active", !hidden);
			positionPopover(settingsPopover, btnSettings);
		});

		btnCloseSettings?.addEventListener("click", () => {
			settingsPopover?.classList.add("hidden");
			btnSettings?.classList.remove("active");
		});

		btnAudio?.addEventListener("click", (e) => {
			e.stopPropagation();
			settingsPopover?.classList.add("hidden");
			btnSettings?.classList.remove("active");
			const hidden = audioPopover?.classList.toggle("hidden");
			btnAudio.classList.toggle("active", !hidden);
			positionPopover(audioPopover, btnAudio);
		});

		btnCloseAudio?.addEventListener("click", () => {
			audioPopover?.classList.add("hidden");
			btnAudio?.classList.remove("active");
		});

		document.addEventListener("click", () => {
			settingsPopover?.classList.add("hidden");
			audioPopover?.classList.add("hidden");
			btnSettings?.classList.remove("active");
			btnAudio?.classList.remove("active");
		});

		settingsPopover?.addEventListener("click", (e) => e.stopPropagation());
		audioPopover?.addEventListener("click", (e) => e.stopPropagation());
	}

	/**
	 * Altera o valor de um select customizado (select nativo + botão + item marcado).
	 * Com emitChange, dispara "change" no select nativo como se o usuário tivesse escolhido.
	 */
	private setCustomSelectValue(selectId: string, value: string, emitChange = false): void {
		const nativeSelect = document.getElementById(selectId) as HTMLSelectElement | null;
		const container = nativeSelect?.closest<HTMLElement>(".custom-select");
		if (!nativeSelect || !container) return;
		const option = container.querySelector<HTMLElement>(`.select-dropdown li[data-value="${CSS.escape(value)}"]`);
		if (!option) return;

		nativeSelect.value = value;
		// Rótulo = só o texto principal do item (sem o subtítulo <small> dos presets)
		const trigger = container.querySelector<HTMLElement>(".select-trigger");
		if (trigger) trigger.textContent = (option.childNodes[0]?.textContent ?? option.textContent ?? "").trim();
		container.querySelectorAll(".select-dropdown li").forEach((li) => li.classList.toggle("selected", li === option));
		if (emitChange) nativeSelect.dispatchEvent(new Event("change", { bubbles: true }));
	}

	private setupCustomSelects(): void {
		document.querySelectorAll<HTMLElement>(".custom-select").forEach((container) => {
			const nativeSelect = container.querySelector("select") as HTMLSelectElement;
			const trigger = container.querySelector(".select-trigger") as HTMLButtonElement;
			const options = container.querySelectorAll(".select-dropdown li");

			if (!nativeSelect || !trigger || !options.length) return;

			const dropdown = container.querySelector<HTMLElement>(".select-dropdown");

			trigger.addEventListener("click", (e) => {
				e.stopPropagation();
				const wasOpen = container.classList.contains("open");
				document.querySelectorAll(".custom-select.open").forEach((el) => el.classList.remove("open"));
				if (wasOpen) return;

				// Abre para cima quando não há espaço abaixo (evita a lista sair da tela)
				if (dropdown) {
					const triggerRect = trigger.getBoundingClientRect();
					const listHeight = dropdown.scrollHeight + 8;
					const spaceBelow = window.innerHeight - triggerRect.bottom;
					const spaceAbove = triggerRect.top;
					container.classList.toggle("drop-up", spaceBelow < listHeight && spaceAbove > spaceBelow);
				}
				container.classList.add("open");
			});

			options.forEach((option) => {
				option.addEventListener("click", () => {
					this.setCustomSelectValue(nativeSelect.id, option.getAttribute("data-value")!, true);
					container.classList.remove("open");
				});
			});
		});

		document.addEventListener("click", () => {
			document.querySelectorAll(".custom-select.open").forEach((el) => el.classList.remove("open"));
		});
	}

	private setupUiClickSounds(): void {
		document.addEventListener(
			"click",
			(e) => {
				const target = (e.target as HTMLElement | null)?.closest(
					[
						"button",
						"[role='button']",
						"[role='menuitem']",
						"[role='option']",
						"[role='tab']",
						".panel-tab",
						".sub-tab",
						".checkbox-label",
						".radio-card",
						".settings-nav-btn",
						".sidebar-toggle-btn",
						".room-item",
						".room-card",
						".user-card",
						".friend-card",
						".friend-request-card",
						".custom-select-trigger",
						".custom-select-option",
						".audio-option",
						".source-item",
						".source-card",
						".account-menu-item",
						".notif-item",
						".notification-item",
					].join(", "),
				) as HTMLElement | null;
				if (!target) return;
				if (
					(target as HTMLButtonElement).disabled ||
					target.getAttribute("aria-disabled") === "true" ||
					target.classList.contains("disabled")
				) {
					return;
				}
				if (target.classList.contains("btn-test-sound")) {
					const testType = target.dataset.soundTest as UiSoundType | undefined;
					if (testType) playUiSound(testType, true);
					return;
				}
				playUiSound("click");
			},
			{ capture: true },
		);
	}

	private syncDiscordPresence(): void {
		if (!window.api?.updateDiscordPresence) return;
		const isStreaming = this.p2pManager?.getIsStreaming() ?? false;
		const isWatching = !isStreaming && this.remoteStreams.size > 0;
		const mode = isStreaming
			? "streaming"
			: isWatching
				? "watching"
				: this.currentRoom
					? "room"
					: "lobby";

		window.api.updateDiscordPresence({
			mode,
			roomName: this.currentRoom?.name,
			memberCount: this.currentRoom?.members?.length,
			isPrivate: this.currentRoom?.isPrivate,
		});
	}

	private async setupAppSettings(): Promise<void> {
		const chkOpenAtLogin = document.getElementById("chk-open-at-login") as HTMLInputElement;
		const chkAutoUpdate = document.getElementById("chk-auto-update") as HTMLInputElement;
		const chkDiscordRpc = document.getElementById("chk-discord-rpc") as HTMLInputElement;

		// Navegação por abas do modal de configurações
		const navButtons = document.querySelectorAll<HTMLButtonElement>(".settings-nav-btn[data-settings-tab]");
		const tabPanels = document.querySelectorAll<HTMLElement>(".settings-tab-panel[data-settings-panel]");
		navButtons.forEach((btn) => {
			btn.addEventListener("click", () => {
				const targetTab = btn.dataset.settingsTab;
				if (!targetTab) return;
				navButtons.forEach((b) => b.classList.toggle("active", b === btn));
				tabPanels.forEach((p) => p.classList.toggle("hidden", p.dataset.settingsPanel !== targetTab));
			});
		});

		if (window.api?.getAppSettings) {
			try {
				const settings = await window.api.getAppSettings();
				if (chkOpenAtLogin) chkOpenAtLogin.checked = settings.openAtLogin;
				if (chkAutoUpdate) chkAutoUpdate.checked = settings.autoUpdate;
			} catch (err) {
				console.warn("[App] Não foi possível carregar as configurações:", err);
			}
		}

		// Discord Rich Presence (persistido no localStorage e sincronizado com o main)
		const savedRpc = localStorage.getItem("shiro-discord-rpc");
		const rpcEnabled = savedRpc !== "false";
		if (chkDiscordRpc) chkDiscordRpc.checked = rpcEnabled;
		if (window.api?.setDiscordRpcEnabled) {
			void window.api.setDiscordRpcEnabled(rpcEnabled).then(() => {
				if (rpcEnabled) this.syncDiscordPresence();
			});
		}
		chkDiscordRpc?.addEventListener("change", async () => {
			const enabled = chkDiscordRpc.checked;
			localStorage.setItem("shiro-discord-rpc", String(enabled));
			if (window.api?.setDiscordRpcEnabled) {
				await window.api.setDiscordRpcEnabled(enabled);
				if (enabled) this.syncDiscordPresence();
			}
		});

		// Sliders e botões de teste dos sons da UI
		const soundTypes: UiSoundType[] = ["click", "notification", "new_message", "mention"];
		for (const type of soundTypes) {
			const slider = document.getElementById(`range-sound-${type}`) as HTMLInputElement | null;
			const label = document.getElementById(`sound-vol-label-${type}`);
			const initialVol = getSoundVolume(type);
			if (slider) {
				slider.value = String(initialVol);
				slider.addEventListener("input", () => {
					const vol = setSoundVolume(type, Number(slider.value));
					if (label) label.textContent = `${vol}%`;
				});
			}
			if (label) {
				label.textContent = `${initialVol}%`;
			}
		}

		chkOpenAtLogin?.addEventListener("change", async () => {
			if (window.api?.setOpenAtLogin) {
				const val = await window.api.setOpenAtLogin(chkOpenAtLogin.checked);
				chkOpenAtLogin.checked = val;
			}
		});

		this.setupAutoUpdateSystem(chkAutoUpdate);
		this.renderDiscordSettings();
	}

	private async renderDiscordSettings(): Promise<void> {
		const container = document.getElementById("discord-app-settings-container");
		if (!container) return;

		// Sincroniza dados atualizados do servidor para refletir vínculos feitos na web ou no navegador
		try {
			const profile = await getProfile();
			if (profile.ok && profile.user) {
				updateUserSession(profile.user);
				this.updateHeaderUserInfo();
			}
		} catch {}

		const user = getUser();
		if (!user) return;

		if (user.discordId) {
			const avatarHtml = user.discordAvatar
				? `<img src="${user.discordAvatar}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;" />`
				: `<i data-lucide="user-check" style="width:20px;height:20px;color:#5865F2;"></i>`;
			container.innerHTML = `
				<div class="discord-card-connected">
					<div class="discord-card-info">
						${avatarHtml}
						<div class="discord-card-texts">
							<span class="discord-card-tag">${this.escapeHtml(user.discordUsername || "Conta Conectada")}</span>
							<span class="discord-card-sub">Vinculada ao Discord</span>
						</div>
					</div>
					<button id="btn-unlink-discord" class="btn btn-secondary btn-sm" type="button" style="color:#ef4444;">
						<i data-lucide="trash-2"></i>
						<span>Desvincular</span>
					</button>
				</div>
			`;
			document.getElementById("btn-unlink-discord")?.addEventListener("click", async () => {
				const confirmed = confirm("Deseja realmente desvincular sua conta do Discord?");
				if (!confirmed) return;
				const res = await unlinkDiscordAccount();
				if (res.ok && res.user) {
					this.renderDiscordSettings();
					this.updateHeaderUserInfo();
				}
			});
		} else {
			container.innerHTML = `
				<div class="discord-card-unconnected">
					<p>Vincule seu Discord para login rápido com um clique e sincronizar seu avatar e banner.</p>
					<button id="btn-link-discord" class="btn btn-discord btn-sm" type="button">
						<svg class="discord-icon" viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
							<path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
						</svg>
						<span>Vincular Discord</span>
					</button>
				</div>
			`;
			document.getElementById("btn-link-discord")?.addEventListener("click", async () => {
				const token = getToken();
				const res = await window.api.discordAuth("link", token || undefined);
				if (res.ok && res.user) {
					updateUserSession(res.user);
					this.renderDiscordSettings();
					this.updateHeaderUserInfo();
				}
			});
		}
		this.refreshIcons();
	}

	private setupAutoUpdateSystem(chkAutoUpdate: HTMLInputElement | null): void {
		// Aplica na hora ao alternar (sem modal de confirmação)
		chkAutoUpdate?.addEventListener("change", async () => {
			if (window.api?.setAutoUpdate) {
				const val = await window.api.setAutoUpdate(chkAutoUpdate.checked);
				chkAutoUpdate.checked = val;
			}
		});

		// Elementos do toast de atualização
		const toast = document.getElementById("toast-update-notification");
		const toastVersion = document.getElementById("toast-update-version");
		const btnApply = document.getElementById("btn-apply-update-now");
		const btnDismiss = document.getElementById("btn-dismiss-update-toast");

		// Elementos do botão no menu da conta
		const btnCheckMenu = document.getElementById("btn-check-updates-menu");
		const iconCheckMenu = document.getElementById("icon-check-updates-menu");
		const textCheckMenu = document.getElementById("text-check-updates-menu");
		const badgeCheckMenu = document.getElementById("badge-update-menu");

		const updateMenuUI = () => {
			if (!textCheckMenu || !badgeCheckMenu) return;
			if (this.updateState.downloadedVersion) {
				badgeCheckMenu.textContent = `v${this.updateState.downloadedVersion}`;
				badgeCheckMenu.className = "account-menu-badge badge-ready";
				textCheckMenu.textContent = `Instalar Atualização`;
			} else if (this.updateState.downloadProgress > 0 && this.updateState.downloadProgress < 100) {
				badgeCheckMenu.textContent = `${Math.round(this.updateState.downloadProgress)}%`;
				badgeCheckMenu.className = "account-menu-badge badge-downloading";
				textCheckMenu.textContent = `Baixando...`;
			} else if (this.updateState.availableVersion) {
				badgeCheckMenu.textContent = `v${this.updateState.availableVersion}`;
				badgeCheckMenu.className = "account-menu-badge";
				textCheckMenu.textContent = `Nova Versão Disponível`;
			} else {
				badgeCheckMenu.className = "account-menu-badge hidden";
				textCheckMenu.textContent = `Verificar Atualizações`;
			}
			this.refreshIcons();
		};

		// Elementos do modal de Atualização Obrigatória (Dev / Mandatory Flag)
		const modalMandatory = document.getElementById("modal-mandatory-update");
		const mandatoryVerEl = document.getElementById("mandatory-update-version");
		const mandatoryProgressWrap = document.getElementById("mandatory-update-progress-wrap");
		const mandatoryProgressBar = document.getElementById("mandatory-progress-bar");
		const mandatoryProgressPercent = document.getElementById("mandatory-progress-percent");
		const btnMandatoryAction = document.getElementById("btn-mandatory-update-action");
		const textMandatoryBtn = document.getElementById("text-mandatory-btn");
		const btnMandatoryExit = document.getElementById("btn-mandatory-exit");

		btnMandatoryExit?.addEventListener("click", () => {
			window.api?.closeWindow?.();
		});

		btnMandatoryAction?.addEventListener("click", async () => {
			if (this.updateState.downloadedVersion) {
				if (window.api?.installUpdate) await window.api.installUpdate();
			} else {
				if (btnMandatoryAction) (btnMandatoryAction as HTMLButtonElement).disabled = true;
				if (textMandatoryBtn) textMandatoryBtn.textContent = "Baixando atualização...";
				if (mandatoryProgressWrap) mandatoryProgressWrap.classList.remove("hidden");
				await window.api?.downloadUpdate?.();
			}
		});

		const triggerMandatoryModal = (version: string) => {
			if (!modalMandatory) return;
			modalMandatory.classList.remove("hidden");
			if (mandatoryVerEl) mandatoryVerEl.textContent = `v${version}`;
			if (!this.updateState.downloadedVersion) {
				if (mandatoryProgressWrap) mandatoryProgressWrap.classList.remove("hidden");
				window.api?.downloadUpdate?.().catch(() => {});
			}
			this.refreshIcons();
		};

		// Evento: Nova versão encontrada no GitHub
		if (window.api?.onUpdateAvailable) {
			window.api.onUpdateAvailable((info: any) => {
				console.log("[App] Nova versão disponível encontrada:", info);
				this.updateState.availableVersion = info.version;
				updateMenuUI();

				const isMandatory = info.mandatory || isUpdateMandatory(info.version, info.releaseNotes, info);
				if (isMandatory) {
					triggerMandatoryModal(info.version);
					return;
				}

				if (this.updateState.isChecking) {
					this.updateState.isChecking = false;
					if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
					void this.showAlert(
						`Uma nova versão (v${info.version}) foi encontrada e o download foi iniciado em segundo plano!`,
						"Atualização Disponível"
					);
				}
			});
		}

		// Evento: Progresso do download
		if (window.api?.onUpdateProgress) {
			window.api.onUpdateProgress((progress) => {
				this.updateState.downloadProgress = progress.percent;
				updateMenuUI();
				if (mandatoryProgressBar) mandatoryProgressBar.style.width = `${progress.percent}%`;
				if (mandatoryProgressPercent) mandatoryProgressPercent.textContent = `${Math.round(progress.percent)}%`;
			});
		}

		// Evento: Atualização baixada com sucesso
		if (window.api?.onUpdateDownloaded) {
			window.api.onUpdateDownloaded((info) => {
				console.log("[App] Atualização baixada com sucesso:", info);
				this.updateState.downloadedVersion = info.version || this.updateState.availableVersion || "recente";
				this.updateState.downloadProgress = 100;
				updateMenuUI();

				if (textMandatoryBtn) textMandatoryBtn.textContent = "Reiniciar e Atualizar Agora";
				if (btnMandatoryAction) {
					(btnMandatoryAction as HTMLButtonElement).disabled = false;
					btnMandatoryAction.classList.add("btn-primary");
				}
				if (mandatoryProgressPercent) mandatoryProgressPercent.textContent = "100%";
				if (mandatoryProgressBar) mandatoryProgressBar.style.width = "100%";

				if (toast && toastVersion) {
					toastVersion.textContent = `v${info.version || ""}`;
					toast.classList.remove("hidden");
					this.refreshIcons();
				}
			});
		}

		// Evento: Já está na versão mais recente
		if (window.api?.onUpdateNotAvailable) {
			window.api.onUpdateNotAvailable(() => {
				console.log("[App] Aplicativo já está na versão mais recente.");
				if (this.updateState.isChecking) {
					this.updateState.isChecking = false;
					if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
					updateMenuUI();
					void this.showAlert(
						"Você já está utilizando a versão mais recente do Shiro Screen Share!",
						"Tudo Atualizado"
					);
				}
			});
		}

		// Evento: Erro na busca de atualizações
		if (window.api?.onUpdateError) {
			window.api.onUpdateError((err) => {
				console.warn("[App] Erro reportado pelo auto-updater:", err);
				if (this.updateState.isChecking) {
					this.updateState.isChecking = false;
					if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
					updateMenuUI();
					void this.showAlert(
						`Não foi possível verificar atualizações: ${err.message}`,
						"Aviso"
					);
				}
			});
		}

		// Clique no botão "Verificar Atualizações" do Menu da Conta
		btnCheckMenu?.addEventListener("click", async (e) => {
			e.stopPropagation();

			// Fecha o dropdown
			document.getElementById("account-dropdown")?.classList.add("hidden");
			document.getElementById("header-user-info")?.setAttribute("aria-expanded", "false");

			// Se já baixou, oferece instalar na hora
			if (this.updateState.downloadedVersion) {
				const confirmApply = await this.showDialog({
					title: "Instalar Atualização",
					message: `A atualização v${this.updateState.downloadedVersion} já está baixada e pronta para ser aplicada.\n\nDeseja reiniciar o Shiro Screen Share agora para concluir a atualização?`,
					confirmLabel: "Reiniciar e Atualizar",
					cancelLabel: "Depois",
					variant: "info",
				});
				if (confirmApply && window.api?.installUpdate) {
					await window.api.installUpdate();
				}
				return;
			}

			// Se estiver baixando
			if (this.updateState.downloadProgress > 0 && this.updateState.downloadProgress < 100) {
				void this.showAlert(
					`O download da versão v${this.updateState.availableVersion || ""} está em andamento (${Math.round(this.updateState.downloadProgress)}%). Aguarde a conclusão para instalar.`,
					"Baixando Atualização"
				);
				return;
			}

			// Se identificou versão disponível mas não baixada
			if (this.updateState.availableVersion) {
				void this.showAlert(
					`A versão v${this.updateState.availableVersion} está disponível. O download está sendo processado em segundo plano.`,
					"Atualização Disponível"
				);
				if (window.api?.downloadUpdate) {
					window.api.downloadUpdate().catch(() => {});
				}
				return;
			}

			// Se nenhuma atualização pendente, inicia a verificação
			if (this.updateState.isChecking) return;
			this.updateState.isChecking = true;

			if (iconCheckMenu) iconCheckMenu.classList.add("spin");
			if (textCheckMenu) textCheckMenu.textContent = "Verificando...";

			try {
				const res: any = await window.api?.checkForUpdates?.();
				if (res && res.isDev) {
					this.updateState.isChecking = false;
					if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
					updateMenuUI();
					void this.showAlert(
						`Você está executando em modo de desenvolvimento local (código-fonte v${res.version || "dev"}). As atualizações automáticas via GitHub Releases funcionam no aplicativo empacotado.`,
						"Ambiente de Desenvolvimento"
					);
				} else if (res && res.error) {
					this.updateState.isChecking = false;
					if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
					updateMenuUI();
					void this.showAlert(`Falha ao buscar atualizações: ${res.error}`, "Aviso");
				}
			} catch (err: any) {
				this.updateState.isChecking = false;
				if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
				updateMenuUI();
				void this.showAlert(`Falha ao verificar atualizações: ${err?.message || err}`, "Aviso");
			} finally {
				setTimeout(() => {
					if (this.updateState.isChecking) {
						this.updateState.isChecking = false;
						if (iconCheckMenu) iconCheckMenu.classList.remove("spin");
						updateMenuUI();
					}
				}, 6000);
			}
		});

		// Botão Aplicar Agora no Toast flutuante
		btnApply?.addEventListener("click", async () => {
			if (btnApply) {
				btnApply.setAttribute("disabled", "true");
				btnApply.innerHTML = `<i data-lucide="loader-2" class="spin"></i> <span>Reiniciando...</span>`;
				this.refreshIcons();
			}
			if (window.api?.installUpdate) {
				await window.api.installUpdate();
			}
		});

		btnDismiss?.addEventListener("click", () => {
			if (toast) toast.classList.add("hidden");
		});
	}

	private setupShiroPromo(): void {
		const openSite = () => {
			window.api?.openExternal?.("https://shirobot.xyz");
		};
		document.getElementById("btn-shiro-promo")?.addEventListener("click", openSite);
		document.getElementById("btn-shiro-promo-visit")?.addEventListener("click", openSite);
	}

	/**
	 * Gira o ícone do botão de atualizar enquanto a tarefa roda (clique ou atualização
	 * automática). Fica no mínimo 600ms para a animação ser perceptível.
	 */
	private async withRefreshSpinner<T>(buttonId: string, task: () => Promise<T>): Promise<T> {
		const button = document.getElementById(buttonId);
		const startedAt = Date.now();
		this.refreshSpinnerCounts.set(buttonId, (this.refreshSpinnerCounts.get(buttonId) ?? 0) + 1);
		button?.classList.add("is-refreshing");
		try {
			return await task();
		} finally {
			setTimeout(() => {
				const pending = (this.refreshSpinnerCounts.get(buttonId) ?? 1) - 1;
				this.refreshSpinnerCounts.set(buttonId, pending);
				if (pending <= 0) button?.classList.remove("is-refreshing");
			}, Math.max(0, 600 - (Date.now() - startedAt)));
		}
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  LINKS DE CONVITE + DEEP LINK shiro://join?invite=<codigo>
	// ------------------------------------------------------------------------------------------------------------------------------

	/** Código do link de convite a partir de uma URL (…/i/codigo) ou do próprio código; null se for código fixo (INV-…) */
	private extractInviteLinkCode(value: string): string | null {
		const fromUrl = value.match(/\/i\/([a-z0-9-]{1,32})/i);
		if (fromUrl) return fromUrl[1].toLowerCase();
		if (/^INV-/i.test(value)) return null;
		return /^[a-z0-9-]{1,32}$/i.test(value) ? value.toLowerCase() : null;
	}

	private async setupDeepLinks(): Promise<void> {
		window.api?.onDeepLink?.((params) => void this.handleDeepLink(params));
		try {
			const pending = await window.api?.getPendingDeepLink?.();
			if (pending) await this.handleDeepLink(pending);
		} catch (err) {
			console.warn("[App] Não foi possível ler o deep link pendente:", err);
		}
	}

	private async handleDeepLink(params: Record<string, string>): Promise<void> {
		console.log("[App] Deep link recebido:", params);
		if (params._action !== "join" || !params.invite) return;
		const code = params.invite.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 32);
		if (!code) return;

		if (this.mainViewReady && isAuthenticated()) {
			await this.joinViaInviteLink(code);
			return;
		}
		// Sem login ainda: entra na sala assim que o login terminar
		this.pendingInviteCode = code;
		const errorEl = document.getElementById("login-error");
		if (errorEl && !document.getElementById("view-login")?.classList.contains("hidden")) {
			errorEl.textContent = "Faça login para entrar na sala do convite.";
			errorEl.classList.add("info");
		}
	}

	private async joinViaInviteLink(code: string): Promise<void> {
		const res = await redeemInviteLink(code);
		if (!res.ok || !res.room) {
			void this.showAlert(res.error || "Não foi possível entrar pelo convite.");
			return;
		}
		await this.onRoomSelected(res.room);
		const notice = { title: "Você entrou pelo convite", message: `Bem-vindo à sala ${res.room.name}!`, type: "info" as const };
		this.showSystemNoticeToast({ id: `invite-${Date.now()}`, date: "Agora", ...notice });
	}

	private formatInviteExpiry(iso: string | null | undefined, isPermanent?: boolean): string {
		if (isPermanent || !iso) return "permanente (infinito)";
		const ms = new Date(iso).getTime() - Date.now();
		if (ms <= 0) return "expirado";
		const hours = Math.floor(ms / 3_600_000);
		if (hours >= 48) return `expira em ${Math.floor(hours / 24)} dias`;
		if (hours >= 1) return `expira em ${hours} h`;
		return `expira em ${Math.max(1, Math.floor(ms / 60_000))} min`;
	}

	private setupInviteLinks(): void {
		const modal = document.getElementById("modal-invite-link");
		const form = document.getElementById("form-invite-link") as HTMLFormElement | null;
		const roomNameEl = document.getElementById("invite-link-room-name");
		const maxUsesInput = document.getElementById("input-invite-max-uses") as HTMLInputElement | null;
		const customInput = document.getElementById("input-invite-custom") as HTMLInputElement | null;
		const errorEl = document.getElementById("invite-link-error");
		const resultBox = document.getElementById("invite-link-result");
		const resultUrl = document.getElementById("invite-link-result-url") as HTMLInputElement | null;
		const btnCopyResult = document.getElementById("btn-copy-invite-link-result");
		const listEl = document.getElementById("invite-links-list");

		const copyWithFeedback = (text: string, button: HTMLElement | null) => {
			navigator.clipboard.writeText(text).catch(() => {});
			if (!button) return;
			const original = button.innerHTML;
			button.innerHTML = `<i data-lucide="check"></i> <span>Copiado!</span>`;
			this.refreshIcons();
			setTimeout(() => {
				button.innerHTML = original;
				this.refreshIcons();
			}, 1500);
		};

		const renderList = async () => {
			if (!listEl || !this.currentRoom) return;
			listEl.innerHTML = `<span class="invite-links-empty">Carregando…</span>`;
			const invites = await listRoomInviteLinks(this.currentRoom.roomId);
			if (invites.length === 0) {
				listEl.innerHTML = `<span class="invite-links-empty">Nenhum link ativo nesta sala.</span>`;
				return;
			}
			listEl.innerHTML = invites
				.map((inv: RoomInviteLink) => {
					const uses = inv.maxUses === null ? `${inv.uses} ${inv.uses === 1 ? "pessoa" : "pessoas"} · sem limite` : `${inv.uses}/${inv.maxUses} pessoas`;
					return `
					<div class="invite-link-item" data-code="${this.escapeHtml(inv.code)}">
						<div class="invite-link-item-info">
							<span class="invite-link-item-url">share.shirobot.xyz/i/${this.escapeHtml(inv.code)}</span>
							<span class="invite-link-item-meta">${uses} · ${this.formatInviteExpiry(inv.expiresAt, inv.isPermanent)} · por @${this.escapeHtml(inv.createdByUsername)}</span>
						</div>
						<button type="button" class="btn-copy-id invite-link-copy" title="Copiar link"><i data-lucide="copy"></i></button>
						<button type="button" class="btn-copy-id invite-link-revoke" title="Desativar link"><i data-lucide="trash-2"></i></button>
					</div>`;
				})
				.join("");
			listEl.querySelectorAll<HTMLElement>(".invite-link-item").forEach((item) => {
				const inv = invites.find((i) => i.code === item.dataset.code);
				if (!inv) return;
				item.querySelector<HTMLElement>(".invite-link-copy")?.addEventListener("click", () => {
					navigator.clipboard.writeText(inv.url).catch(() => {});
					item.classList.add("copied");
					setTimeout(() => item.classList.remove("copied"), 1200);
				});
				item.querySelector<HTMLElement>(".invite-link-revoke")?.addEventListener("click", async () => {
					const ok = await this.showDialog({
					title: "Desativar link",
					message: `Desativar o link share.shirobot.xyz/i/${inv.code}? Quem tiver o link não vai mais conseguir entrar.`,
					confirmLabel: "Desativar",
					cancelLabel: "Cancelar",
					variant: "danger",
				});
				if (!ok) return;
					const res = await revokeInviteLink(inv.code);
					if (!res.ok) void this.showAlert(res.error || "Não foi possível desativar o link.");
					await renderList();
				});
			});
			this.refreshIcons();
		};

		const openModal = () => {
			if (!this.currentRoom) return;
			if (roomNameEl) roomNameEl.textContent = this.currentRoom.name;
			form?.reset();
			this.setCustomSelectValue("select-invite-duration", "24");
			const me = getUser();
			const isOwner = Boolean(
				me && (this.currentRoom.ownerId === me.id || this.currentRoom.createdBy === me.username),
			);
			const allowPermanent = Boolean(this.currentRoom.isFavorite && isOwner);
			const permOpt = document.getElementById("opt-invite-permanent") as HTMLOptionElement | null;
			const permLi = document.getElementById("li-invite-permanent");
			if (permOpt) permOpt.hidden = !allowPermanent;
			if (permLi) permLi.classList.toggle("hidden", !allowPermanent);
			if (errorEl) errorEl.textContent = "";
			resultBox?.classList.add("hidden");
			this.showModal(modal);
			this.refreshIcons();
			void renderList();
		};
		const closeModal = () => this.hideModalAnimated(modal);

		document.getElementById("btn-open-invite-link")?.addEventListener("click", openModal);
		document.getElementById("btn-close-invite-link")?.addEventListener("click", closeModal);
		modal?.addEventListener("click", (e) => {
			if (e.target === modal) closeModal();
		});

		// Link personalizado: minúsculas, números e hífen, até 10 caracteres
		customInput?.addEventListener("input", () => {
			const clean = customInput.value.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").slice(0, 10);
			if (clean !== customInput.value) customInput.value = clean;
		});

		btnCopyResult?.addEventListener("click", () => {
			if (resultUrl?.value) copyWithFeedback(resultUrl.value, btnCopyResult);
		});

		form?.addEventListener("submit", async (e) => {
			e.preventDefault();
			if (!this.currentRoom) return;
			if (errorEl) errorEl.textContent = "";

			const durationHours = parseInt((document.getElementById("select-invite-duration") as HTMLSelectElement)?.value || "24", 10);
			const maxUsesRaw = maxUsesInput?.value.trim() ?? "";
			const maxUses = maxUsesRaw ? parseInt(maxUsesRaw, 10) : null;
			const customCode = customInput?.value.replace(/^-+|-+$/g, "") ?? "";

			if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
				if (errorEl) errorEl.textContent = "O limite de pessoas deve ser um número a partir de 1 (ou vazio para sem limite).";
				return;
			}
			if (customCode && customCode.length < 3) {
				if (errorEl) errorEl.textContent = "O link personalizado precisa ter pelo menos 3 caracteres.";
				return;
			}

			this.setAuthLoading("btn-create-invite-link", true);
			const res = await createInviteLink({
				roomId: this.currentRoom.roomId,
				durationHours,
				isPermanent: durationHours === -1,
				maxUses,
				customCode: customCode || undefined,
			});
			this.setAuthLoading("btn-create-invite-link", false);

			if (!res.ok || !res.invite) {
				if (errorEl) errorEl.textContent = res.error || "Não foi possível criar o link.";
				return;
			}

			if (resultUrl) resultUrl.value = res.invite.url;
			resultBox?.classList.remove("hidden");
			copyWithFeedback(res.invite.url, btnCopyResult);
			await renderList();
		});
	}

	/**
	 * Diálogo do app no lugar de alert()/confirm() nativos (que abriam a janela do sistema).
	 * Com cancelLabel vira uma confirmação e resolve true/false; sem, é só um aviso.
	 */
	private showDialog(opts: {
		title?: string;
		message: string;
		confirmLabel?: string;
		cancelLabel?: string;
		variant?: "info" | "warning" | "danger";
	}): Promise<boolean> {
		const run = () =>
			new Promise<boolean>((resolve) => {
				const modal = document.getElementById("modal-app-dialog");
				const titleEl = document.getElementById("app-dialog-title");
				const messageEl = document.getElementById("app-dialog-message");
				const iconEl = document.getElementById("app-dialog-icon");
				const btnConfirm = document.getElementById("app-dialog-confirm") as HTMLButtonElement | null;
				const btnCancel = document.getElementById("app-dialog-cancel") as HTMLButtonElement | null;
				if (!modal || !btnConfirm || !btnCancel) {
					resolve(opts.cancelLabel ? window.confirm(opts.message) : (window.alert(opts.message), true));
					return;
				}

				const variant = opts.variant ?? (opts.cancelLabel ? "warning" : "info");
				const icon = variant === "info" ? "info" : "alert-triangle";
				modal.dataset.variant = variant;
				if (titleEl) titleEl.textContent = opts.title ?? (variant === "info" ? "Aviso" : "Atenção");
				if (messageEl) messageEl.textContent = opts.message;
				if (iconEl) iconEl.innerHTML = `<i data-lucide="${icon}"></i>`;
				btnConfirm.textContent = opts.confirmLabel ?? "OK";
				btnConfirm.className = `btn ${variant === "danger" ? "btn-danger" : "btn-primary"}`;
				btnCancel.textContent = opts.cancelLabel ?? "Cancelar";
				btnCancel.classList.toggle("hidden", !opts.cancelLabel);

				const finish = (result: boolean) => {
					btnConfirm.removeEventListener("click", onConfirm);
					btnCancel.removeEventListener("click", onCancel);
					modal.removeEventListener("click", onBackdrop);
					document.removeEventListener("keydown", onKey, true);
					this.hideModalAnimated(modal);
					resolve(result);
				};
				const onConfirm = () => finish(true);
				const onCancel = () => finish(false);
				const onBackdrop = (e: MouseEvent) => {
					if (e.target === modal) finish(false);
				};
				const onKey = (e: KeyboardEvent) => {
					if (e.key === "Escape") {
						e.preventDefault();
						e.stopPropagation(); // não fecha outros modais/tela cheia junto
						finish(false);
					} else if (e.key === "Enter") {
						e.preventDefault();
						finish(true);
					}
				};

				btnConfirm.addEventListener("click", onConfirm);
				btnCancel.addEventListener("click", onCancel);
				modal.addEventListener("click", onBackdrop);
				document.addEventListener("keydown", onKey, true);

				this.showModal(modal);
				this.refreshIcons();
				btnConfirm.focus();
			});

		const next = this.dialogQueue.then(run, run);
		this.dialogQueue = next.catch(() => {});
		return next;
	}

	private showAlert(message: string, title?: string): Promise<boolean> {
		return this.showDialog({ message, title });
	}

	/** Abre um modal (cancela um fechamento animado em andamento, se houver) */
	private showModal(modal: HTMLElement | null): void {
		if (!modal) return;
		const pending = this.modalCloseTimers.get(modal);
		if (pending) {
			clearTimeout(pending);
			this.modalCloseTimers.delete(modal);
		}
		modal.classList.remove("is-closing", "hidden");
	}

	/** Fecha um modal com animação de saída (em vez de sumir de uma vez) */
	private hideModalAnimated(modal: HTMLElement | null): void {
		if (!modal || modal.classList.contains("hidden") || this.modalCloseTimers.has(modal)) return;
		modal.classList.add("is-closing");
		// Duração igual à animação .is-closing no CSS; timer em vez de animationend para
		// funcionar também quando a animação não roda (janela oculta)
		const timer = setTimeout(() => {
			this.modalCloseTimers.delete(modal);
			modal.classList.remove("is-closing");
			modal.classList.add("hidden");
		}, 200);
		this.modalCloseTimers.set(modal, timer);
	}

	/**
	 * Menu da conta: clicar no perfil do header abre o dropdown com
	 * Tutorial, Perfil, Configurações e Sair da Conta.
	 */
	private setupAccountMenu(): void {
		const trigger = document.getElementById("header-user-info");
		const dropdown = document.getElementById("account-dropdown");
		const menu = document.getElementById("account-menu");
		const settingsModal = document.getElementById("modal-app-settings");
		if (!trigger || !dropdown || !menu) return;

		const setOpen = (open: boolean) => {
			dropdown.classList.toggle("hidden", !open);
			trigger.classList.toggle("active", open);
			trigger.setAttribute("aria-expanded", String(open));
		};

		trigger.addEventListener("click", (e) => {
			e.stopPropagation();
			setOpen(dropdown.classList.contains("hidden"));
		});
		// Escolher qualquer item fecha o menu (as ações de cada item são registradas nos setups próprios)
		dropdown.addEventListener("click", (e) => {
			if ((e.target as HTMLElement).closest(".account-dropdown-item")) setOpen(false);
		});
		document.addEventListener("click", (e) => {
			if (!menu.contains(e.target as Node)) setOpen(false);
		});
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape") setOpen(false);
		});

		const closeSettings = () => this.hideModalAnimated(settingsModal);
		document.getElementById("btn-open-app-settings")?.addEventListener("click", () => {
			void this.renderDiscordSettings();
			this.showModal(settingsModal);
		});
		document.getElementById("btn-close-app-settings")?.addEventListener("click", closeSettings);
		settingsModal?.addEventListener("click", (e) => {
			if (e.target === settingsModal) closeSettings();
		});
	}

	private setupAboutAndLegalModals(): void {
		const aboutModal = document.getElementById("modal-about");
		const legalModal = document.getElementById("modal-legal");

		const openLegal = (tab: "terms" | "privacy") => {
			if (!legalModal) return;
			const isPrivacy = tab === "privacy";
			const tabTerms = document.getElementById("tab-legal-terms");
			const tabPrivacy = document.getElementById("tab-legal-privacy");
			const contentTerms = document.getElementById("legal-content-terms");
			const contentPrivacy = document.getElementById("legal-content-privacy");
			const externalLink = document.getElementById("link-legal-external") as HTMLAnchorElement | null;

			tabTerms?.classList.toggle("active", !isPrivacy);
			tabPrivacy?.classList.toggle("active", isPrivacy);
			contentTerms?.classList.toggle("hidden", isPrivacy);
			contentPrivacy?.classList.toggle("hidden", !isPrivacy);

			if (externalLink) {
				externalLink.href = isPrivacy
					? "https://share.shirobot.xyz/privacidade"
					: "https://share.shirobot.xyz/termos";
			}

			this.showModal(legalModal);
			this.refreshIcons();
		};

		// 1. Botões da tela de login
		document.getElementById("btn-login-terms")?.addEventListener("click", (e) => {
			e.preventDefault();
			openLegal("terms");
		});
		document.getElementById("btn-login-privacy")?.addEventListener("click", (e) => {
			e.preventDefault();
			openLegal("privacy");
		});

		// 2. Menu "Sobre o App"
		document.getElementById("btn-open-about")?.addEventListener("click", () => {
			if (aboutModal) this.showModal(aboutModal);
			this.refreshIcons();
		});

		const closeAbout = () => this.hideModalAnimated(aboutModal);
		document.getElementById("btn-close-about")?.addEventListener("click", closeAbout);
		aboutModal?.addEventListener("click", (e) => {
			if (e.target === aboutModal) closeAbout();
		});

		// Botões dentro do modal Sobre
		document.getElementById("btn-about-open-terms")?.addEventListener("click", () => {
			closeAbout();
			openLegal("terms");
		});
		document.getElementById("btn-about-open-privacy")?.addEventListener("click", () => {
			closeAbout();
			openLegal("privacy");
		});
		document.getElementById("btn-about-open-github")?.addEventListener("click", () => {
			window.api?.openExternal?.("https://github.com/ti0hito/shiro-screen-share-desktop");
		});

		// 3. Modal Legal
		const closeLegal = () => this.hideModalAnimated(legalModal);
		document.getElementById("btn-close-legal")?.addEventListener("click", closeLegal);
		document.getElementById("btn-close-legal-footer")?.addEventListener("click", closeLegal);
		legalModal?.addEventListener("click", (e) => {
			if (e.target === legalModal) closeLegal();
		});

		document.getElementById("tab-legal-terms")?.addEventListener("click", () => openLegal("terms"));
		document.getElementById("tab-legal-privacy")?.addEventListener("click", () => openLegal("privacy"));

		document.getElementById("btn-legal-open-browser")?.addEventListener("click", () => {
			const tabPrivacy = document.getElementById("tab-legal-privacy");
			const isPrivacy = tabPrivacy?.classList.contains("active");
			const url = isPrivacy
				? "https://share.shirobot.xyz/privacidade"
				: "https://share.shirobot.xyz/termos";
			window.api?.openExternal?.(url);
		});
	}

	private setupThemeToggle(): void {
		const chkLight = document.getElementById("chk-light-theme") as HTMLInputElement | null;
		const savedTheme = localStorage.getItem("shiro-theme") || "dark";
		this.applyTheme(savedTheme);

		chkLight?.addEventListener("change", () => {
			const next = chkLight.checked ? "light" : "dark";
			this.applyTheme(next);
			localStorage.setItem("shiro-theme", next);
		});
	}

	private applyTheme(theme: string): void {
		document.documentElement.setAttribute("data-theme", theme);
		const chkLight = document.getElementById("chk-light-theme") as HTMLInputElement | null;
		if (chkLight) chkLight.checked = theme === "light";
	}


	// ------------------------------------------------------------------------------------------------------------------------------
	//  SISTEMA DE AMIGOS & CONVITES
	// ------------------------------------------------------------------------------------------------------------------------------
	private setupFriendsSystem(): void {
		// Abrir modal de adicionar amigo
		document.getElementById("btn-open-add-friend")?.addEventListener("click", () => {
			const modal = document.getElementById("modal-add-friend");
			if (modal) modal.classList.remove("hidden");
			(document.getElementById("input-add-friend-target") as HTMLInputElement)?.focus();
			this.refreshIcons();
		});

		const closeAddModal = () => {
			document.getElementById("modal-add-friend")?.classList.add("hidden");
			const err = document.getElementById("add-friend-error");
			const succ = document.getElementById("add-friend-success");
			if (err) err.textContent = "";
			if (succ) {
				succ.textContent = "";
				succ.classList.add("hidden");
			}
		};

		document.getElementById("btn-close-add-friend")?.addEventListener("click", closeAddModal);
		document.getElementById("btn-cancel-add-friend")?.addEventListener("click", closeAddModal);

		// Submeter pedido de amizade
		document.getElementById("form-add-friend")?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const targetInput = document.getElementById("input-add-friend-target") as HTMLInputElement | null;
			const target = targetInput?.value.trim();
			const errorEl = document.getElementById("add-friend-error");
			const successEl = document.getElementById("add-friend-success");

			if (!target) {
				if (errorEl) errorEl.textContent = "Digite o nome de usuário ou ID.";
				return;
			}

			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}

			this.setAuthLoading("btn-submit-add-friend", true);
			const res = await sendFriendRequest(target);
			this.setAuthLoading("btn-submit-add-friend", false);

			if (!res.ok) {
				if (errorEl) errorEl.textContent = res.error ?? "Erro ao enviar pedido de amizade.";
				return;
			}

			if (successEl) {
				successEl.textContent = res.message || "Pedido de amizade enviado com sucesso!";
				successEl.classList.remove("hidden");
			}

			if (targetInput) targetInput.value = "";
			await this.refreshFriends();

			setTimeout(() => {
				closeAddModal();
			}, 1200);
		});

		// Botão de atualizar lista de amigos
		document.getElementById("btn-refresh-friends")?.addEventListener("click", () => this.refreshFriends());
	}

	private async refreshFriends(): Promise<boolean> {
		return this.withRefreshSpinner("btn-refresh-friends", () => this.refreshFriendsNow());
	}

	private async optimisticRemoveFriend(friendId: string): Promise<void> {
		const previousFriends = [...this.friends];
		const targetFriend = this.friends.find((f) => f.id === friendId);
		this.friends = this.friends.filter((f) => f.id !== friendId);
		this.friendsLoaded = true;
		this.renderFriendsUI();

		try {
			const res = await rejectFriend(friendId);
			if (res && res.ok === false) {
				throw new Error(res.error || "Não foi possível remover o amigo.");
			}
			await this.refreshFriends();
		} catch (err: any) {
			console.error("[App] Erro ao remover amigo:", err);
			this.friends = previousFriends;
			this.friendsLoaded = true;
		this.renderFriendsUI();
			const name = targetFriend?.nickname || targetFriend?.username || "o amigo";
			void this.showAlert(err?.message || `Não foi possível remover ${name}. Tente novamente.`, "Falha ao remover amigo");
		}
	}

	private async optimisticDismissFriendRequest(userId: string): Promise<void> {
		const previousRequests = [...this.friendRequests];
		this.friendRequests = this.friendRequests.filter((r) => r.fromUserId !== userId);
		if (this.activeFriendRequest?.fromUserId === userId) {
			const toast = document.getElementById("toast-friend-request");
			if (toast) toast.classList.add("hidden");
			this.activeFriendRequest = null;
		}
		this.friendsLoaded = true;
		this.renderFriendsUI();

		try {
			const res = await rejectFriend(userId);
			if (res && res.ok === false) {
				throw new Error(res.error || "Não foi possível recusar o pedido.");
			}
			await this.refreshFriends();
		} catch (err: any) {
			console.error("[App] Erro ao recusar pedido de amizade:", err);
			this.friendRequests = previousRequests;
			this.friendsLoaded = true;
		this.renderFriendsUI();
			void this.showAlert(err?.message || "Não foi possível recusar o pedido. Tente novamente.", "Falha na notificação");
		}
	}

	private async optimisticDismissRoomInvite(inviteId: string): Promise<void> {
		const previousInvites = [...this.roomInvites];
		this.roomInvites = this.roomInvites.filter((inv) => inv.id !== inviteId);
		if (this.activeRoomInvite?.id === inviteId) {
			const toast = document.getElementById("toast-room-invite");
			if (toast) toast.classList.add("hidden");
			this.activeRoomInvite = null;
		}
		this.friendsLoaded = true;
		this.renderFriendsUI();

		try {
			await dismissRoomInvite(inviteId);
			await this.refreshFriends();
		} catch (err: any) {
			console.error("[App] Erro ao recusar convite de sala:", err);
			this.roomInvites = previousInvites;
			this.friendsLoaded = true;
		this.renderFriendsUI();
			void this.showAlert(err?.message || "Não foi possível recusar o convite. Tente novamente.", "Falha no convite");
		}
	}

	private async optimisticClearAllNotifications(): Promise<void> {
		const previousRequests = [...this.friendRequests];
		const previousInvites = [...this.roomInvites];
		const previousSystemNotices = [...this.systemNotices];

		// 1. Limpa avisos de sistema no localStorage e na memória
		for (const sys of this.systemNotices) {
			try {
				const dismissed: string[] = JSON.parse(localStorage.getItem("shiro_dismissed_notices") || "[]");
				if (!dismissed.includes(sys.id)) {
					dismissed.push(sys.id);
					localStorage.setItem("shiro_dismissed_notices", JSON.stringify(dismissed));
				}
			} catch {}
		}
		this.systemNotices = [];

		// 2. Limpa pedidos e convites otimisticamente
		this.friendRequests = [];
		this.roomInvites = [];

		const toastFriend = document.getElementById("toast-friend-request");
		if (toastFriend) toastFriend.classList.add("hidden");
		this.activeFriendRequest = null;

		const toastRoom = document.getElementById("toast-room-invite");
		if (toastRoom) toastRoom.classList.add("hidden");
		this.activeRoomInvite = null;

		this.friendsLoaded = true;
		this.renderFriendsUI();

		// 3. Dispara as chamadas da API em paralelo
		const promises: Promise<any>[] = [];
		for (const req of previousRequests) {
			promises.push(
				rejectFriend(req.fromUserId).catch((err) => {
					console.warn(`[App] Falha ao dispensar pedido de ${req.fromUsername}:`, err);
					return { ok: false };
				})
			);
		}
		for (const inv of previousInvites) {
			promises.push(
				dismissRoomInvite(inv.id).catch((err) => {
					console.warn(`[App] Falha ao dispensar convite ${inv.id}:`, err);
					return { ok: false };
				})
			);
		}

		await Promise.all(promises);
		await this.refreshFriends();
	}

	private updateFriendsBadgeDot(): void {
		const dot = document.getElementById("friends-badge-dot");
		const hasNotif = this.friendRequests.length > 0 || this.roomInvites.length > 0;
		if (dot) {
			if (hasNotif) dot.classList.remove("hidden");
			else dot.classList.add("hidden");
		}
	}

	private renderFriendsUI(): void {
		this.updateFriendsBadgeDot();
		this.renderFriendRequests();
		this.renderFriendsList();
		this.renderNotifications();
		this.checkRoomInvites();
		this.checkFriendRequestsToast();
	}

	private async refreshFriendsNow(): Promise<boolean> {
		try {
			const res = await getFriends();
			// Falha na API: mantém amigos/pedidos/convites anteriores
			if (!res.ok) return false;
			this.friends = res.friends;
			this.friendRequests = res.friendRequests;
			this.roomInvites = res.roomInvites;

			if (this.roomInvites.length > 0) {
				console.log(`[App] 📬 ${this.roomInvites.length} convite(s) de sala encontrado(s):`, this.roomInvites);
			}

			this.friendsLoaded = true;
		this.renderFriendsUI();
			return true;
		} catch (err) {
			console.warn("[App] Erro ao carregar amigos:", err);
			return false;
		}
	}

	private renderFriendRequests(): void {
		const section = document.getElementById("friend-requests-section");
		const countEl = document.getElementById("friend-requests-count");
		const listEl = document.getElementById("friend-requests-list");

		if (!section || !listEl) return;

		if (this.friendRequests.length === 0) {
			section.classList.add("hidden");
			return;
		}

		section.classList.remove("hidden");
		if (countEl) countEl.textContent = this.friendRequests.length.toString();

		listEl.innerHTML = this.friendRequests
			.map((req: FriendRequest) => {
				const initial = (req.fromUsername || "?")[0].toUpperCase();
				return `
				<div class="friend-request-card" data-user-id="${this.escapeHtml(req.fromUserId)}" data-username="${this.escapeHtml(req.fromUsername)}" title="Clique para ver o perfil do usuário">
					<div class="friend-card-avatar">${initial}</div>
					<div class="friend-card-details">
						<span class="friend-card-name">@${this.escapeHtml(req.fromUsername)}</span>
						<span class="friend-card-sub">Quer ser seu amigo</span>
					</div>
					<div class="friend-card-actions">
						<button class="btn btn-primary btn-xs btn-accept-friend" data-user-id="${this.escapeHtml(req.fromUserId)}" title="Aceitar pedido">
							<i data-lucide="check"></i>
						</button>
						<button class="btn btn-danger-ghost btn-xs btn-reject-friend" data-user-id="${this.escapeHtml(req.fromUserId)}" title="Recusar">
							<i data-lucide="x"></i>
						</button>
					</div>
				</div>`;
			})
			.join("");

		listEl.querySelectorAll<HTMLElement>(".friend-request-card").forEach((card) => {
			card.addEventListener("click", () => {
				const userId = card.dataset.userId!;
				const username = card.dataset.username!;
				listEl.querySelectorAll(".friend-request-card").forEach((c) => c.classList.remove("selected"));
				card.classList.add("selected");
				const userObj = this.onlineUsers.find((u) => u.id === userId || u.username === username) || {
					id: userId,
					username: username,
					nickname: username,
					isOnline: true,
				};
				this.showUserMiniProfile(userObj, card);
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-accept-friend").forEach((btn) => {
			btn.addEventListener("click", async (e) => {
				e.stopPropagation();
				const userId = btn.dataset.userId!;
				btn.disabled = true;
				await acceptFriendRequest(userId);
				await this.refreshFriends();
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-reject-friend").forEach((btn) => {
			btn.addEventListener("click", async (e) => {
				e.stopPropagation();
				const userId = btn.dataset.userId!;
				void this.optimisticDismissFriendRequest(userId);
			});
		});

		this.refreshIcons();
	}

	private renderFriendsList(): void {
		const listEl = document.getElementById("friends-list");
		if (!listEl) return;

		if (this.friends.length === 0) {
			listEl.innerHTML = `
				<div class="users-empty">
					<i data-lucide="user-plus"></i>
					<span>Nenhum amigo adicionado ainda. Clique em <b>+ Adicionar</b> acima!</span>
				</div>`;
			this.refreshIcons();
			return;
		}

		const inCurrentRoom = !!this.currentRoom;

		listEl.innerHTML = this.friends
			.map((f: FriendInfo) => {
				const displayName = f.nickname ? this.escapeHtml(f.nickname) : this.escapeHtml(f.username);
				const initial = (displayName && displayName.length > 0) ? displayName[0].toUpperCase() : "?";
				const avatarHtml = f.avatar && f.avatar.trim().startsWith("http")
					? `<img src="${this.escapeHtml(f.avatar.trim())}" alt="${displayName}" onerror="this.remove(); this.parentElement.textContent='${initial}';" />`
					: initial;

				const roomStatus = f.currentRoom
					? `<span class="friend-card-room-badge"><i data-lucide="radio"></i>${this.escapeHtml(f.currentRoom.name)}</span>`
					: (f.isOnline ? '<span class="friend-online-text">Disponível</span>' : '<span class="friend-offline-text">Offline</span>');

				return `
				<div class="friend-card" data-friend-id="${f.id}">
					<div class="user-card-avatar-wrapper">
						<div class="user-card-avatar">${avatarHtml}</div>
						<div class="user-card-status-dot ${f.isOnline ? "" : "offline"}" title="${f.isOnline ? "Online" : "Offline"}"></div>
					</div>
					<div class="friend-card-info">
						<span class="friend-card-name">${displayName}</span>
						<div class="friend-card-sub">@${this.escapeHtml(f.username)} • ${roomStatus}</div>
					</div>
					<div class="friend-card-actions">
						${
							inCurrentRoom && f.isOnline
								? `<button class="btn-friend-invite btn-invite-friend-room" data-friend-id="${f.id}" title="Convidar para sua sala ativa">
									<i data-lucide="radio"></i>
									<span>Convidar</span>
								</button>`
								: ""
						}
						<button class="btn-friend-remove btn-remove-friend" data-friend-id="${f.id}" title="Desfazer amizade">
							<i data-lucide="trash-2"></i>
						</button>
					</div>
				</div>`;
			})
			.join("");

		listEl.querySelectorAll<HTMLButtonElement>(".btn-invite-friend-room").forEach((btn) => {
			btn.addEventListener("click", async () => {
				if (!this.currentRoom) return;
				const friendId = btn.dataset.friendId!;
				btn.disabled = true;
				btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i>`;
				this.refreshIcons();

				const res = await inviteFriendToRoom(friendId, this.currentRoom.roomId);
				if (res.ok) {
					btn.innerHTML = `<i data-lucide="check"></i> <span>Enviado!</span>`;
					this.refreshIcons();
					setTimeout(() => {
						btn.disabled = false;
						btn.innerHTML = `<i data-lucide="radio"></i> <span>Convidar</span>`;
						this.refreshIcons();
					}, 2000);
				} else {
					btn.disabled = false;
					btn.innerHTML = `<i data-lucide="radio"></i> <span>Convidar</span>`;
					this.refreshIcons();
					void this.showAlert(res.error || "Erro ao convidar amigo.");
				}
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-remove-friend").forEach((btn) => {
			btn.addEventListener("click", async () => {
				const friendId = btn.dataset.friendId!;
				const ok = await this.showDialog({
					title: "Desfazer amizade",
					message: "Deseja realmente desfazer a amizade com este usuário?",
					confirmLabel: "Desfazer amizade",
					cancelLabel: "Cancelar",
					variant: "danger",
				});
				if (!ok) return;
				void this.optimisticRemoveFriend(friendId);
			});
		});

		listEl.querySelectorAll<HTMLElement>(".friend-card").forEach((card) => {
			card.addEventListener("click", (e) => {
				if ((e.target as HTMLElement).closest("button")) return;
				const friendId = card.dataset.friendId;
				if (this.activeMiniProfileUserId === friendId) {
					this.hideUserMiniProfile();
					return;
				}
				listEl.querySelectorAll(".friend-card").forEach((c) => c.classList.remove("selected"));
				card.classList.add("selected");
				const friendObj = this.friends.find((f: FriendInfo) => f.id === friendId);
				if (friendObj) {
					this.showUserMiniProfile(friendObj, card);
				}
			});
		});

		this.refreshIcons();
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  MODAL: GERENCIAR SALA (DONO / PROPRIETÁRIO)
	// ------------------------------------------------------------------------------------------------------------------------------
	private setupRoomSettingsModal(): void {
		const modal = document.getElementById("modal-room-settings");
		const btnOpen = document.getElementById("btn-room-settings");
		const btnClose = document.getElementById("btn-close-room-settings");
		const btnCancel = document.getElementById("btn-cancel-room-settings");
		const btnDeleteRoom = document.getElementById("btn-delete-room-settings") as HTMLButtonElement | null;
		const form = document.getElementById("form-room-settings");

		const inputName = document.getElementById("room-settings-name") as HTMLInputElement | null;
		const inputPass = document.getElementById("room-settings-password") as HTMLInputElement | null;
		const inputMax = document.getElementById("room-settings-max-members") as HTMLInputElement | null;
		const inputPinned = document.getElementById("room-settings-pinned-days") as HTMLSelectElement | null;
		const privacyBadge = document.getElementById("room-settings-privacy-badge");
		const passHint = document.getElementById("room-settings-password-hint");
		const removePassWrap = document.getElementById("room-settings-remove-password-wrap");
		const removePassCheckbox = document.getElementById("room-settings-remove-password") as HTMLInputElement | null;
		const btnGenPass = document.getElementById("btn-generate-room-settings-password");

		const codeText = document.getElementById("room-settings-invite-code-text");
		const btnCopyCode = document.getElementById("btn-copy-settings-invite-code");
		const btnRegenCode = document.getElementById("btn-regenerate-invite-code");

		const errorEl = document.getElementById("room-settings-error");
		const successEl = document.getElementById("room-settings-success");

		const openModal = () => {
			if (!this.currentRoom) return;
			const user = getUser();
			const isOwner = !!(user && this.currentRoom && (this.currentRoom.ownerId === user.id || this.currentRoom.createdBy === user.username));
			if (!isOwner) return;

			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}

			if (inputName) inputName.value = this.currentRoom.name;
			if (inputPass) {
				inputPass.value = "";
				inputPass.disabled = false;
			}
			if (inputMax) inputMax.value = (this.currentRoom.maxMembers || 15).toString();
			if (codeText) codeText.textContent = this.currentRoom.inviteCode || "INV-XXXXXX";
			if (inputPinned) {
				if (this.currentRoom.isFavorite) {
					inputPinned.value = "-1";
				} else if (this.currentRoom.pinnedUntil && new Date(this.currentRoom.pinnedUntil).getTime() > Date.now()) {
					const daysLeft = Math.ceil((new Date(this.currentRoom.pinnedUntil).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
					if (daysLeft > 30) inputPinned.value = "-1";
					else if (daysLeft > 7) inputPinned.value = "14";
					else if (daysLeft > 3) inputPinned.value = "7";
					else if (daysLeft > 1) inputPinned.value = "3";
					else inputPinned.value = "1";
				} else {
					inputPinned.value = "0";
				}
			}

			if (removePassCheckbox) removePassCheckbox.checked = false;

			if (this.currentRoom.isPrivate) {
				if (privacyBadge) {
					privacyBadge.className = "badge badge-private";
					privacyBadge.textContent = "Privada";
				}
				if (passHint) {
					passHint.textContent = "Deixe em branco para manter a senha atual, digite 8 dígitos para alterar, ou marque abaixo para remover.";
				}
				if (inputPass) inputPass.placeholder = "Nova senha de 8 dígitos (ou deixe em branco)";
				removePassWrap?.classList.remove("hidden");
			} else {
				if (privacyBadge) {
					privacyBadge.className = "badge badge-public";
					privacyBadge.textContent = "Pública";
				}
				if (passHint) {
					passHint.textContent = "Digite 8 dígitos para definir uma senha e tornar a sala privada.";
				}
				if (inputPass) inputPass.placeholder = "8 dígitos numéricos";
				removePassWrap?.classList.add("hidden");
			}

			modal?.classList.remove("hidden");
			this.refreshIcons();
			inputName?.focus();
		};

		const closeModal = () => {
			modal?.classList.add("hidden");
			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}
		};

		btnOpen?.addEventListener("click", openModal);
		btnClose?.addEventListener("click", closeModal);
		btnCancel?.addEventListener("click", closeModal);

		btnGenPass?.addEventListener("click", () => {
			const randomPass = Math.floor(10000000 + Math.random() * 90000000).toString();
			if (inputPass) {
				inputPass.disabled = false;
				inputPass.value = randomPass;
			}
			if (removePassCheckbox) removePassCheckbox.checked = false;
		});

		removePassCheckbox?.addEventListener("change", () => {
			if (!inputPass) return;
			if (removePassCheckbox.checked) {
				inputPass.value = "";
				inputPass.disabled = true;
			} else {
				inputPass.disabled = false;
			}
		});

		btnCopyCode?.addEventListener("click", () => {
			if (!this.currentRoom?.inviteCode) return;
			navigator.clipboard.writeText(this.currentRoom.inviteCode);
			if (btnCopyCode) {
				btnCopyCode.innerHTML = `<i data-lucide="check"></i> <span>Copiado!</span>`;
				this.refreshIcons();
				setTimeout(() => {
					btnCopyCode.innerHTML = `<i data-lucide="copy"></i> <span>Copiar</span>`;
					this.refreshIcons();
				}, 1500);
			}
		});

		btnRegenCode?.addEventListener("click", async () => {
			if (!this.currentRoom) return;
			if (btnRegenCode) {
				btnRegenCode.setAttribute("disabled", "true");
				btnRegenCode.innerHTML = `<i data-lucide="loader-2" class="spin"></i>`;
				this.refreshIcons();
			}

			const res = await updateRoomSettings(this.currentRoom.roomId, { regenerateInviteCode: true });
			if (btnRegenCode) {
				btnRegenCode.removeAttribute("disabled");
				btnRegenCode.innerHTML = `<i data-lucide="rotate-cw"></i> <span>Regenerar</span>`;
				this.refreshIcons();
			}

			if (res.ok && res.room) {
				this.currentRoom = res.room;
				if (codeText) codeText.textContent = res.room.inviteCode || "";
				this.updateCurrentRoomBanner();
			} else {
				if (errorEl) errorEl.textContent = res.error || "Erro ao regenerar código de convite.";
			}
		});

		form?.addEventListener("submit", async (e) => {
			e.preventDefault();
			if (!this.currentRoom) return;

			const name = inputName?.value.trim();
			const pass = inputPass?.value.trim();
			const maxMembers = inputMax ? parseInt(inputMax.value, 10) : undefined;
			const shouldRemovePassword = removePassCheckbox?.checked;

			if (!name) {
				if (errorEl) errorEl.textContent = "O nome da sala não pode estar vazio.";
				return;
			}

			if (pass && !shouldRemovePassword && !/^\d{8}$/.test(pass)) {
				if (errorEl) errorEl.textContent = "A senha deve conter exatamente 8 dígitos numéricos.";
				return;
			}

			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}

			this.setAuthLoading("btn-save-room-settings", true);

			const updatePayload: any = { name };
			if (shouldRemovePassword) {
				updatePayload.password = "";
			} else if (pass) {
				updatePayload.password = pass;
			}

			if (maxMembers && !isNaN(maxMembers)) {
				updatePayload.maxMembers = maxMembers;
			}
			if (inputPinned) {
				const pinnedVal = parseInt(inputPinned.value, 10);
				updatePayload.pinnedDays = pinnedVal;
				updatePayload.isFavorite = pinnedVal === -1;
			}

			const res = await updateRoomSettings(this.currentRoom.roomId, updatePayload);
			this.setAuthLoading("btn-save-room-settings", false);

			if (!res.ok || !res.room) {
				if (errorEl) errorEl.textContent = res.error || "Erro ao atualizar configurações da sala.";
				return;
			}

			this.currentRoom = res.room;
			this.updateCurrentRoomBanner();
			await this.refreshRooms();

			if (successEl) {
				successEl.textContent = "Configurações da sala salvas com sucesso!";
				successEl.classList.remove("hidden");
			}

			setTimeout(() => {
				closeModal();
			}, 900);
		});
	}

	//  MODAL: ENTRAR POR CÓDIGO DE CONVITE / ID
	private setupRoomManageModal(): void {
		const modal = document.getElementById("modal-room-manage");
		const btnOpen = document.getElementById("btn-open-room-manage");
		const btnClose = document.getElementById("btn-close-room-manage");
		const errEl = document.getElementById("room-manage-error");
		const okEl = document.getElementById("room-manage-success");

		let currentState: RoomManageState | null = null;
		let activeTab = "users";

		const showMsg = (err?: string, ok?: string) => {
			if (errEl) errEl.textContent = err || "";
			if (okEl) {
				okEl.textContent = ok || "";
				okEl.classList.toggle("hidden", !ok);
			}
		};

		const renderState = (state: RoomManageState) => {
			currentState = state;
			const isOwner = state.myPermissions?.role === "owner";

			const wlToggle = document.getElementById("manage-whitelist-toggle") as HTMLInputElement | null;
			if (wlToggle) wlToggle.checked = state.accessMode === "whitelist";

			const wlList = document.getElementById("manage-whitelist-list");
			if (wlList) {
				wlList.innerHTML = state.whitelist.length
					? state.whitelist
							.map(
								(u) => `<span class="manage-chip">@${this.escapeHtml(u.username)} <button type="button" class="manage-chip-del" data-wl-id="${this.escapeHtml(u.id)}" title="Remover">×</button></span>`,
							)
							.join("")
					: `<span class="manage-sub">Nenhum usuário na whitelist.</span>`;
				wlList.querySelectorAll<HTMLButtonElement>("[data-wl-id]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						const res = await removeRoomWhitelist(state.roomId, btn.dataset.wlId!);
						if (res.ok && res.manage) renderState(res.manage);
						else showMsg(res.error);
					});
				});
			}

			const memList = document.getElementById("manage-members-list");
			if (memList) {
				const others = state.members.filter((m) => m.id !== state.ownerId && m.username !== state.createdBy);
				memList.innerHTML = others.length
					? others
							.map(
								(u) => `<div class="manage-user-row"><span>@${this.escapeHtml(u.username)}</span><div style="display:flex;gap:6px;"><button type="button" class="btn btn-secondary btn-xs" data-kick-id="${this.escapeHtml(u.id)}" data-kick-name="${this.escapeHtml(u.username)}">Expulsar</button><button type="button" class="btn btn-danger btn-xs" data-ban-id="${this.escapeHtml(u.id)}" data-ban-name="${this.escapeHtml(u.username)}">Banir</button></div></div>`,
							)
							.join("")
					: `<span class="manage-sub">Nenhum outro membro conectado no momento.</span>`;
				memList.querySelectorAll<HTMLButtonElement>("[data-kick-id]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						const res = await kickUserFromRoom(state.roomId, btn.dataset.kickName!, btn.dataset.kickId!);
						if (res.ok) {
							const refreshed = await getRoomManageState(state.roomId);
							if (refreshed.ok && refreshed.manage) renderState(refreshed.manage);
							showMsg(undefined, "Usuário expulso.");
						} else showMsg(res.error);
					});
				});
				memList.querySelectorAll<HTMLButtonElement>("[data-ban-id]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						const res = await banRoomUser(state.roomId, btn.dataset.banId!, btn.dataset.banName!);
						if (res.ok && res.manage) {
							renderState(res.manage);
							showMsg(undefined, res.message || "Usuário banido.");
						} else showMsg(res.error);
					});
				});
			}

			const blList = document.getElementById("manage-blacklist-list");
			if (blList) {
				blList.innerHTML = state.blacklist.length
					? state.blacklist
							.map(
								(u) => `<span class="manage-chip is-banned">@${this.escapeHtml(u.username)} <button type="button" class="manage-chip-del" data-unban-id="${this.escapeHtml(u.id)}" title="Desbanir">Desbanir</button></span>`,
							)
							.join("")
					: `<span class="manage-sub">Nenhum usuário banido.</span>`;
				blList.querySelectorAll<HTMLButtonElement>("[data-unban-id]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						const res = await unbanRoomUser(state.roomId, btn.dataset.unbanId!);
						if (res.ok && res.manage) renderState(res.manage);
						else showMsg(res.error);
					});
				});
			}

			const modsList = document.getElementById("manage-mods-list");
			if (modsList) {
				modsList.innerHTML = state.moderators.length
					? state.moderators
							.map(
								(u) => `<span class="manage-chip">@${this.escapeHtml(u.username)} ${isOwner ? `<button type="button" class="manage-chip-del" data-mod-del="${this.escapeHtml(u.id)}" title="Remover Mod">×</button>` : ""}</span>`,
							)
							.join("")
					: `<span class="manage-sub">Nenhum moderador definido.</span>`;
				modsList.querySelectorAll<HTMLButtonElement>("[data-mod-del]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						const res = await removeRoomModerator(state.roomId, btn.dataset.modDel!);
						if (res.ok && res.manage) renderState(res.manage);
						else showMsg(res.error);
					});
				});
			}

			const setCheck = (id: string, val: boolean) => {
				const el = document.getElementById(id) as HTMLInputElement | null;
				if (el) {
					el.checked = Boolean(val);
					el.disabled = !isOwner;
				}
			};
			setCheck("perm-mod-stream", state.rolePermissions.moderator.canStream);
			setCheck("perm-mod-chat", state.rolePermissions.moderator.canChat);
			setCheck("perm-mod-links", state.rolePermissions.moderator.canSendLinks);
			setCheck("perm-mod-invites", state.rolePermissions.moderator.canCreateInvites);
			setCheck("perm-mod-users", state.rolePermissions.moderator.canManageUsers);
			setCheck("perm-all-stream", state.rolePermissions.everyone.canStream);
			setCheck("perm-all-chat", state.rolePermissions.everyone.canChat);
			setCheck("perm-all-links", state.rolePermissions.everyone.canSendLinks);
			setCheck("perm-all-invites", state.rolePermissions.everyone.canCreateInvites);

			const userPermList = document.getElementById("manage-userperms-list");
			if (userPermList) {
				const triBtn = (uid: string, field: string, label: string, val: boolean | null) => {
					const cls = val === true ? "is-allow" : val === false ? "is-deny" : "";
					const txt = val === true ? "Permitir" : val === false ? "Negar" : "Herdar";
					return `<button type="button" class="manage-tri-btn ${cls}" data-uperm-id="${this.escapeHtml(uid)}" data-uperm-field="${field}" data-uperm-val="${String(val)}">${label}: <strong>${txt}</strong></button>`;
				};
				userPermList.innerHTML = state.userPermissions.length
					? state.userPermissions
							.map(
								(u) => `<div class="manage-userperm-card"><div class="manage-row-between"><strong>@${this.escapeHtml(u.username)}</strong><button type="button" class="manage-chip-del" data-uperm-clear="${this.escapeHtml(u.id)}">Limpar</button></div><div class="manage-tri-row">${triBtn(u.id, "canStream", "Transmitir", u.canStream)}${triBtn(u.id, "canChat", "Chat", u.canChat)}${triBtn(u.id, "canSendLinks", "Links", u.canSendLinks)}${triBtn(u.id, "canCreateInvites", "Convites", u.canCreateInvites)}</div></div>`,
							)
							.join("")
					: `<span class="manage-sub">Nenhuma permissão individual configurada.</span>`;

				userPermList.querySelectorAll<HTMLButtonElement>("[data-uperm-field]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						if (!isOwner) return;
						const cur = btn.dataset.upermVal;
						const next = cur === "null" ? true : cur === "true" ? false : null;
						const res = await updateRoomUserPermission(state.roomId, {
							targetUserId: btn.dataset.upermId!,
							[btn.dataset.upermField!]: next,
						});
						if (res.ok && res.manage) renderState(res.manage);
						else showMsg(res.error);
					});
				});
				userPermList.querySelectorAll<HTMLButtonElement>("[data-uperm-clear]").forEach((btn) => {
					btn.addEventListener("click", async () => {
						if (!isOwner) return;
						const res = await updateRoomUserPermission(state.roomId, {
							targetUserId: btn.dataset.upermClear!,
							canStream: null,
							canChat: null,
							canSendLinks: null,
							canCreateInvites: null,
						});
						if (res.ok && res.manage) renderState(res.manage);
						else showMsg(res.error);
					});
				});
			}

			const fixedUrlEl = document.getElementById("manage-fixed-invite-url");
			if (fixedUrlEl) {
				fixedUrlEl.textContent = state.fixedInviteCode
					? `https://share.shirobot.xyz/i/${state.fixedInviteCode}`
					: "Nenhum convite permanente criado ainda (crie pelo botão 🔗)";
			}

			document.querySelectorAll<HTMLElement>("[data-manage-tab]").forEach((tabBtn) => {
				const t = tabBtn.dataset.manageTab!;
				if ((t === "permissions" || t === "ownership") && !isOwner) {
					tabBtn.classList.add("hidden");
				} else {
					tabBtn.classList.remove("hidden");
				}
			});
		};

		const switchTab = (tab: string) => {
			activeTab = tab;
			document.querySelectorAll<HTMLElement>("[data-manage-tab]").forEach((b) => {
				b.classList.toggle("active", b.dataset.manageTab === tab);
			});
			["users", "permissions", "invite", "ownership"].forEach((t) => {
				document.getElementById(`manage-pane-${t}`)?.classList.toggle("hidden", t !== activeTab);
			});
		};

		document.querySelectorAll<HTMLElement>("[data-manage-tab]").forEach((b) => {
			b.addEventListener("click", () => switchTab(b.dataset.manageTab || "users"));
		});

		const openModal = async () => {
			if (!this.currentRoom) return;
			showMsg();
			switchTab("users");
			modal?.classList.remove("hidden");
			this.refreshIcons();
			const res = await getRoomManageState(this.currentRoom.roomId);
			if (res.ok && res.manage) renderState(res.manage);
			else showMsg(res.error || "Erro ao carregar painel.");
		};
		const closeModal = () => modal?.classList.add("hidden");

		btnOpen?.addEventListener("click", () => void openModal());
		btnClose?.addEventListener("click", closeModal);

		document.getElementById("manage-whitelist-toggle")?.addEventListener("change", async (e) => {
			if (!currentState) return;
			const checked = (e.target as HTMLInputElement).checked;
			const res = await setRoomAccessMode(currentState.roomId, checked ? "whitelist" : "open");
			if (res.ok && res.manage) renderState(res.manage);
			else showMsg(res.error);
		});

		document.getElementById("btn-manage-add-whitelist")?.addEventListener("click", async () => {
			const inp = document.getElementById("manage-whitelist-input") as HTMLInputElement | null;
			if (!currentState || !inp?.value.trim()) return;
			const res = await addRoomWhitelist(currentState.roomId, inp.value.trim());
			if (res.ok && res.manage) {
				inp.value = "";
				renderState(res.manage);
			} else showMsg(res.error);
		});

		document.getElementById("btn-manage-add-mod")?.addEventListener("click", async () => {
			const inp = document.getElementById("manage-mod-input") as HTMLInputElement | null;
			if (!currentState || !inp?.value.trim()) return;
			const res = await addRoomModerator(currentState.roomId, inp.value.trim());
			if (res.ok && res.manage) {
				inp.value = "";
				renderState(res.manage);
			} else showMsg(res.error);
		});

		const bindRoleCheck = (id: string, role: "moderator" | "everyone", field: string) => {
			document.getElementById(id)?.addEventListener("change", async (e) => {
				if (!currentState) return;
				const val = (e.target as HTMLInputElement).checked;
				const res = await updateRoomRolePermissions(currentState.roomId, { [role]: { [field]: val } });
				if (res.ok && res.manage) renderState(res.manage);
				else showMsg(res.error);
			});
		};
		bindRoleCheck("perm-mod-stream", "moderator", "canStream");
		bindRoleCheck("perm-mod-chat", "moderator", "canChat");
		bindRoleCheck("perm-mod-links", "moderator", "canSendLinks");
		bindRoleCheck("perm-mod-invites", "moderator", "canCreateInvites");
		bindRoleCheck("perm-mod-users", "moderator", "canManageUsers");
		bindRoleCheck("perm-all-stream", "everyone", "canStream");
		bindRoleCheck("perm-all-chat", "everyone", "canChat");
		bindRoleCheck("perm-all-links", "everyone", "canSendLinks");
		bindRoleCheck("perm-all-invites", "everyone", "canCreateInvites");

		document.getElementById("btn-manage-load-userperm")?.addEventListener("click", async () => {
			const inp = document.getElementById("manage-userperm-input") as HTMLInputElement | null;
			if (!currentState || !inp?.value.trim()) return;
			const res = await updateRoomUserPermission(currentState.roomId, {
				username: inp.value.trim(),
				canChat: true,
			});
			if (res.ok && res.manage) {
				inp.value = "";
				renderState(res.manage);
			} else showMsg(res.error);
		});

		document.getElementById("btn-copy-manage-fixed-invite")?.addEventListener("click", () => {
			if (!currentState?.fixedInviteCode) return;
			navigator.clipboard.writeText(`https://share.shirobot.xyz/i/${currentState.fixedInviteCode}`);
			showMsg(undefined, "Link permanente copiado!");
		});

		document.getElementById("btn-manage-transfer")?.addEventListener("click", async () => {
			const inp = document.getElementById("manage-transfer-input") as HTMLInputElement | null;
			if (!currentState || !inp?.value.trim()) return;
			const target = inp.value.trim().replace(/^@/, "");
			if (!confirm(`Transferir posse da sala fixa "${currentState.name}" para @${target}?`)) return;
			const res = await transferRoomOwnership(currentState.roomId, target);
			if (res.ok) {
				showMsg(undefined, res.message || "Posse transferida!");
				closeModal();
				await this.refreshRooms();
			} else showMsg(res.error);
		});

		document.getElementById("btn-manage-delete-room")?.addEventListener("click", async () => {
			if (!currentState) return;
			if (!confirm(`Excluir permanentemente a sala fixa "${currentState.name}" e seu convite infinito?`)) return;
			const res = await deleteRoom(currentState.roomId);
			if (res.ok) {
				closeModal();
				this.currentRoom = null;
				this.chatManager.leaveRoom();
				this.updateCurrentRoomBanner();
				await this.refreshRooms();
			} else showMsg(res.error);
		});
	}

	private setupJoinByInviteModal(): void {
		const tabId = document.getElementById("tab-join-mode-id");
		const tabInvite = document.getElementById("tab-join-mode-invite");
		const formId = document.getElementById("form-join-by-id");
		const formInvite = document.getElementById("form-join-by-invite-code");
		const indicator = document.getElementById("join-tab-indicator");

		tabId?.addEventListener("click", () => {
			tabId.classList.add("active");
			tabInvite?.classList.remove("active");
			indicator?.classList.remove("on-register");
			formId?.classList.remove("hidden");
			formInvite?.classList.add("hidden");
			(document.getElementById("join-by-id-room-id") as HTMLInputElement)?.focus();
		});

		tabInvite?.addEventListener("click", () => {
			tabInvite.classList.add("active");
			tabId?.classList.remove("active");
			indicator?.classList.add("on-register");
			formInvite?.classList.remove("hidden");
			formId?.classList.add("hidden");
			(document.getElementById("join-invite-code-input") as HTMLInputElement)?.focus();
		});

		const closeJoinModal = () => {
			document.getElementById("modal-join-by-id")?.classList.add("hidden");
			const err1 = document.getElementById("join-by-id-error");
			const err2 = document.getElementById("join-by-invite-error");
			if (err1) err1.textContent = "";
			if (err2) err2.textContent = "";
		};

		document.getElementById("btn-cancel-join-by-invite")?.addEventListener("click", closeJoinModal);

		// Submissão por Código de Convite Direto
		formInvite?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const codeInput = document.getElementById("join-invite-code-input") as HTMLInputElement | null;
			const raw = codeInput?.value.trim() ?? "";
			const errorEl = document.getElementById("join-by-invite-error");

			if (!raw) {
				if (errorEl) errorEl.textContent = "Digite o código ou cole o link de convite.";
				return;
			}

			if (errorEl) errorEl.textContent = "";
			this.setAuthLoading("btn-submit-join-by-invite", true);
			// Link (…/i/codigo) ou código de link → convite novo; "INV-…" → código fixo da sala
			const linkCode = this.extractInviteLinkCode(raw);
			let res = linkCode ? await redeemInviteLink(linkCode) : await joinRoomByInvite(raw.toUpperCase());
			if (!res.ok && linkCode && !/\/i\//i.test(raw)) {
				// Não era um link: tenta como código fixo da sala
				const legacy = await joinRoomByInvite(raw.toUpperCase());
				if (legacy.ok) res = legacy;
			}
			this.setAuthLoading("btn-submit-join-by-invite", false);

			if (!res.ok || !res.room) {
				if (errorEl) errorEl.textContent = res.error || "Código de convite inválido ou expirado.";
				return;
			}

			closeJoinModal();
			await this.onRoomSelected(res.room);
		});
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  TOAST: CONVITES DE SALA EM TEMPO REAL
	// ------------------------------------------------------------------------------------------------------------------------------
	private setupRoomInvitesToast(): void {
		const toast = document.getElementById("toast-room-invite");
		const btnAccept = document.getElementById("btn-accept-room-invite");
		const btnDismiss = document.getElementById("btn-dismiss-room-invite");

		btnAccept?.addEventListener("click", async () => {
			if (!this.activeRoomInvite) return;
			const invite = this.activeRoomInvite;
			if (toast) toast.classList.add("hidden");

			await dismissRoomInvite(invite.id);
			this.activeRoomInvite = null;

			// Entra direto usando o código de convite da sala
			const res = await joinRoomByInvite(invite.inviteCode);
			if (res.ok && res.room) {
				await this.onRoomSelected(res.room);
			} else {
				// Fallback caso a sala seja pública
				const resJoin = await joinRoom(invite.roomId);
				if (resJoin.ok && resJoin.room) {
					await this.onRoomSelected(resJoin.room);
				} else {
					void this.showAlert(res.error || "Não foi possível entrar na sala convidada.");
				}
			}
		});

		btnDismiss?.addEventListener("click", async () => {
			if (!this.activeRoomInvite) return;
			const invite = this.activeRoomInvite;
			void this.optimisticDismissRoomInvite(invite.id);
		});
	}

	private checkRoomInvites(): void {
		const toast = document.getElementById("toast-room-invite");
		const senderEl = document.getElementById("toast-invite-sender");
		const roomNameEl = document.getElementById("toast-invite-room-name");

		if (!toast || !senderEl || !roomNameEl) return;

		// Se já estiver na sala do convite, não exibe
		const validInvites = this.roomInvites.filter(
			(inv: RoomInvite) => !this.currentRoom || this.currentRoom.roomId !== inv.roomId,
		);

		if (validInvites.length === 0) {
			if (this.roomInvites.length > 0) {
				console.log("[App] Convite(s) recebido(s), mas ignorado(s) pois você já está na sala:", this.roomInvites);
			}
			if (this.activeRoomInvite) {
				toast.classList.add("hidden");
				this.activeRoomInvite = null;
			}
			return;
		}

		const latestInvite = validInvites[0];
		if (this.activeRoomInvite?.id !== latestInvite.id) {
			this.activeRoomInvite = latestInvite;
			const senderName = latestInvite.fromNickname || latestInvite.fromUsername;
			senderEl.textContent = senderName;
			roomNameEl.textContent = latestInvite.roomName;
			console.log(`[App] 🔔 Exibindo toast de convite para sala '${latestInvite.roomName}' de ${senderName}`);
			toast.classList.remove("hidden");
			playUiSound("notification");
			this.refreshIcons();
		}
	}

	private setupFriendRequestToast(): void {
		const toast = document.getElementById("toast-friend-request");
		const contentEl = document.getElementById("toast-friend-req-content");
		const btnAccept = document.getElementById("btn-accept-toast-friend");
		const btnDismiss = document.getElementById("btn-dismiss-toast-friend");

		// Clicar no corpo do toast abre o mini perfil da pessoa para visualizá-la
		contentEl?.addEventListener("click", () => {
			if (!this.activeFriendRequest) return;
			const req = this.activeFriendRequest;
			if (toast) toast.classList.add("hidden");

			const userObj = this.onlineUsers.find((u) => u.id === req.fromUserId || u.username === req.fromUsername) || {
				id: req.fromUserId,
				username: req.fromUsername,
				nickname: req.fromUsername,
				isOnline: true,
			};
			if (toast) {
				this.showUserMiniProfile(userObj, toast);
			}
		});

		btnAccept?.addEventListener("click", async (e) => {
			e.stopPropagation();
			if (!this.activeFriendRequest) return;
			const req = this.activeFriendRequest;
			if (toast) toast.classList.add("hidden");

			await acceptFriendRequest(req.fromUserId);
			this.activeFriendRequest = null;
			await this.refreshFriends();
		});

		btnDismiss?.addEventListener("click", async (e) => {
			e.stopPropagation();
			if (!this.activeFriendRequest) return;
			const req = this.activeFriendRequest;
			void this.optimisticDismissFriendRequest(req.fromUserId);
		});
	}

	private checkFriendRequestsToast(): void {
		const toast = document.getElementById("toast-friend-request");
		const senderEl = document.getElementById("toast-friend-req-sender");
		if (!toast || !senderEl) return;

		if (this.friendRequests.length === 0) {
			if (this.activeFriendRequest) {
				toast.classList.add("hidden");
				this.activeFriendRequest = null;
			}
			return;
		}

		const latestReq = this.friendRequests[0];
		if (this.activeFriendRequest?.fromUserId !== latestReq.fromUserId) {
			this.activeFriendRequest = latestReq;
			senderEl.textContent = `@${latestReq.fromUsername}`;
			console.log(`[App] 🔔 Exibindo toast de pedido de amizade de @${latestReq.fromUsername}`);
			toast.classList.remove("hidden");
			playUiSound("notification");
			this.refreshIcons();
		}
	}

	private setupNotificationsPopover(): void {
		const btnToggle = document.getElementById("btn-notifications-toggle");
		const popover = document.getElementById("notifications-popover");
		const btnClose = document.getElementById("btn-close-notifs");
		const btnClear = document.getElementById("btn-clear-notifs");
		const btnCreateNotice = document.getElementById("btn-open-create-notice");

		const updateDevBtn = () => {
			const currentUser = getUser();
			if (btnCreateNotice) {
				if (currentUser && currentUser.id === DEV_ADMIN_ID) {
					btnCreateNotice.classList.remove("hidden");
				} else {
					btnCreateNotice.classList.add("hidden");
				}
			}
		};
		updateDevBtn();

		btnToggle?.addEventListener("click", (e) => {
			e.stopPropagation();
			if (!popover) return;
			updateDevBtn();
			const isHidden = popover.classList.contains("hidden");
			if (isHidden) {
				popover.classList.remove("hidden");
				this.renderNotifications();
			} else {
				popover.classList.add("hidden");
			}
		});

		btnClose?.addEventListener("click", () => {
			popover?.classList.add("hidden");
		});

		popover?.addEventListener("click", (e) => {
			const target = e.target as HTMLElement;

			// Dispensar aviso do sistema via delegação
			const btnDismissSys = target.closest<HTMLButtonElement>(".btn-notif-dismiss-sys");
			if (btnDismissSys) {
				e.preventDefault();
				e.stopPropagation();
				const id = btnDismissSys.getAttribute("data-notice-id") || btnDismissSys.dataset.noticeId;
				if (id) {
					this.dismissSystemNotice(id);
				}
				return;
			}
		});

		btnClear?.addEventListener("click", (e) => {
			e.stopPropagation();
			void this.optimisticClearAllNotifications();
		});

		// Filtros por abas
		const filterTabs = document.querySelectorAll<HTMLButtonElement>(".notif-filter-tab");
		filterTabs.forEach((tab) => {
			tab.addEventListener("click", () => {
				const filter = tab.dataset.filter as "all" | "friends" | "invites" | "system" | undefined;
				if (!filter) return;
				this.activeNotifFilter = filter;
				filterTabs.forEach((t) => t.classList.toggle("active", t.dataset.filter === filter));
				this.renderNotifications();
			});
		});

		document.addEventListener("click", (e) => {
			const target = e.target as HTMLElement;
			if (popover && !popover.classList.contains("hidden")) {
				if (!popover.contains(target) && !btnToggle?.contains(target)) {
					popover.classList.add("hidden");
				}
			}
		});

		window.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && popover && !popover.classList.contains("hidden")) {
				popover.classList.add("hidden");
			}
		});

		this.renderNotifications();
	}

	private isNoticeDismissed(id: string): boolean {
		try {
			const dismissed: string[] = JSON.parse(localStorage.getItem("shiro_dismissed_notices") || "[]");
			return Array.isArray(dismissed) && dismissed.includes(id);
		} catch {
			return false;
		}
	}

	public dismissSystemNotice(id: string): void {
		try {
			const dismissed: string[] = JSON.parse(localStorage.getItem("shiro_dismissed_notices") || "[]");
			if (!dismissed.includes(id)) {
				dismissed.push(id);
				localStorage.setItem("shiro_dismissed_notices", JSON.stringify(dismissed));
			}
		} catch (err) {
			console.warn("[App] Erro ao persistir aviso dispensado:", err);
		}
		this.systemNotices = this.systemNotices.filter((s) => s.id !== id);
		this.renderNotifications();
	}

	private renderNotifications(): void {
		const listEl = document.getElementById("notifications-list");
		const emptyEl = document.getElementById("notifications-empty-state");
		const badgeEl = document.getElementById("header-notif-badge");
		const totalBadge = document.getElementById("notif-total-badge");

		const countAllEl = document.getElementById("count-notif-all");
		const countFriendsEl = document.getElementById("count-notif-friends");
		const countInvitesEl = document.getElementById("count-notif-invites");
		const countSystemEl = document.getElementById("count-notif-system");

		const friendsCount = this.friendRequests.length;
		const invitesCount = this.roomInvites.length;
		const activeSystemNotices = this.systemNotices.filter((s) => !this.isNoticeDismissed(s.id));
		const systemCount = activeSystemNotices.length;
		const totalCount = friendsCount + invitesCount + systemCount;

		if (countAllEl) countAllEl.textContent = totalCount.toString();
		if (countFriendsEl) countFriendsEl.textContent = friendsCount.toString();
		if (countInvitesEl) countInvitesEl.textContent = invitesCount.toString();
		if (countSystemEl) countSystemEl.textContent = systemCount.toString();
		if (totalBadge) totalBadge.textContent = totalCount.toString();

		if (badgeEl) {
			if (totalCount > 0) {
				badgeEl.textContent = totalCount > 99 ? "99+" : totalCount.toString();
				badgeEl.classList.remove("hidden");
			} else {
				badgeEl.classList.add("hidden");
			}
		}

		const btnToggle = document.getElementById("btn-notifications-toggle");
		if (btnToggle) {
			if (totalCount > 0) {
				btnToggle.classList.add("has-notifs");
				if (invitesCount > 0) {
					btnToggle.classList.add("has-invites");
				} else {
					btnToggle.classList.remove("has-invites");
				}
			} else {
				btnToggle.classList.remove("has-notifs", "has-invites");
			}
		}

		if (!listEl) return;

		let itemsHtml = "";
		let visibleCount = 0;

		// 1. Pedidos de Amizade
		if (this.activeNotifFilter === "all" || this.activeNotifFilter === "friends") {
			for (const req of this.friendRequests) {
				visibleCount++;
				itemsHtml += `
					<div class="notif-item" data-type="friend">
						<div class="notif-item-header">
							<div class="notif-item-icon friend">
								<i data-lucide="user-plus"></i>
							</div>
							<div class="notif-item-body">
								<div class="notif-item-title">
									<strong>@${this.escapeHtml(req.fromUsername)}</strong> quer ser seu amigo
								</div>
								<div class="notif-item-sub">Pedido de amizade pendente</div>
							</div>
						</div>
						<div class="notif-item-actions">
							<button type="button" class="btn btn-ghost btn-xs btn-notif-profile" data-user-id="${this.escapeHtml(req.fromUserId)}" data-username="${this.escapeHtml(req.fromUsername)}" title="Ver Perfil">
								<i data-lucide="user"></i> <span>Ver Perfil</span>
							</button>
							<button type="button" class="btn btn-primary btn-xs btn-notif-accept-friend" data-user-id="${this.escapeHtml(req.fromUserId)}">
								<i data-lucide="check"></i> <span>Aceitar</span>
							</button>
							<button type="button" class="btn btn-danger-ghost btn-xs btn-notif-reject-friend" data-user-id="${this.escapeHtml(req.fromUserId)}" title="Recusar">
								<i data-lucide="x"></i> <span>Recusar</span>
							</button>
						</div>
					</div>
				`;
			}
		}

		// 2. Convites de Sala
		if (this.activeNotifFilter === "all" || this.activeNotifFilter === "invites") {
			for (const inv of this.roomInvites) {
				visibleCount++;
				const sender = inv.fromNickname || inv.fromUsername;
				itemsHtml += `
					<div class="notif-item" data-type="invite">
						<div class="notif-item-header">
							<div class="notif-item-icon invite">
								<i data-lucide="radio"></i>
							</div>
							<div class="notif-item-body">
								<div class="notif-item-title">
									<strong>${this.escapeHtml(sender)}</strong> convidou você para a sala
								</div>
								<div class="notif-item-sub">Sala: <strong style="color: #c4b5fd;">${this.escapeHtml(inv.roomName)}</strong></div>
							</div>
						</div>
						<div class="notif-item-actions">
							<button type="button" class="btn btn-primary btn-xs btn-notif-join-room" data-invite-id="${this.escapeHtml(inv.id)}" data-invite-code="${this.escapeHtml(inv.inviteCode)}" data-room-id="${this.escapeHtml(inv.roomId)}">
								<i data-lucide="log-in"></i> <span>Entrar na Sala</span>
							</button>
							<button type="button" class="btn btn-ghost btn-xs btn-notif-dismiss-invite" data-invite-id="${this.escapeHtml(inv.id)}" title="Recusar">
								<span>Recusar</span>
							</button>
						</div>
					</div>
				`;
			}
		}

		// 3. Avisos do Sistema
		if (this.activeNotifFilter === "all" || this.activeNotifFilter === "system") {
			for (const sys of activeSystemNotices) {
				visibleCount++;
				itemsHtml += `
					<div class="notif-item" data-type="system">
						<div class="notif-item-header">
							<div class="notif-item-icon system">
								<i data-lucide="info"></i>
							</div>
							<div class="notif-item-body">
								<div class="notif-item-title">${this.escapeHtml(sys.title)}</div>
								<div class="notif-item-sub">${this.escapeHtml(sys.message)}</div>
							</div>
						</div>
						<div class="notif-item-actions">
							<button type="button" class="btn btn-ghost btn-xs btn-notif-dismiss-sys" data-notice-id="${this.escapeHtml(sys.id)}" title="Dispensar aviso">
								<i data-lucide="check"></i> <span>Dispensar</span>
							</button>
						</div>
					</div>
				`;
			}
		}

		listEl.innerHTML = itemsHtml;

		if (emptyEl) {
			if (visibleCount === 0) emptyEl.classList.remove("hidden");
			else emptyEl.classList.add("hidden");
		}

		// Ações dos botões nas notificações:
		listEl.querySelectorAll<HTMLButtonElement>(".btn-notif-profile").forEach((btn) => {
			btn.addEventListener("click", () => {
				const userId = btn.dataset.userId!;
				const username = btn.dataset.username!;
				const userObj = this.onlineUsers.find((u) => u.id === userId || u.username === username) || {
					id: userId,
					username: username,
					nickname: username,
					isOnline: true,
				};
				const popover = document.getElementById("notifications-popover");
				if (popover) popover.classList.add("hidden");
				this.showUserMiniProfile(userObj, btn);
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-notif-accept-friend").forEach((btn) => {
			btn.addEventListener("click", async () => {
				const userId = btn.dataset.userId!;
				btn.disabled = true;
				await acceptFriendRequest(userId);
				await this.refreshFriends();
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-notif-reject-friend").forEach((btn) => {
			btn.addEventListener("click", async () => {
				const userId = btn.dataset.userId!;
				void this.optimisticDismissFriendRequest(userId);
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-notif-join-room").forEach((btn) => {
			btn.addEventListener("click", async () => {
				const inviteId = btn.dataset.inviteId!;
				const inviteCode = btn.dataset.inviteCode!;
				const roomId = btn.dataset.roomId!;
				btn.disabled = true;
				await dismissRoomInvite(inviteId);

				const popover = document.getElementById("notifications-popover");
				if (popover) popover.classList.add("hidden");

				const res = await joinRoomByInvite(inviteCode);
				if (res.ok && res.room) {
					await this.onRoomSelected(res.room);
				} else {
					const resJoin = await joinRoom(roomId);
					if (resJoin.ok && resJoin.room) {
						await this.onRoomSelected(resJoin.room);
					} else {
						void this.showAlert(res.error || "Não foi possível entrar na sala.");
					}
				}
				await this.refreshFriends();
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-notif-dismiss-invite").forEach((btn) => {
			btn.addEventListener("click", async () => {
				const inviteId = btn.dataset.inviteId!;
				void this.optimisticDismissRoomInvite(inviteId);
			});
		});

		listEl.querySelectorAll<HTMLButtonElement>(".btn-notif-dismiss-sys").forEach((btn) => {
			btn.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				const id = btn.getAttribute("data-notice-id") || btn.dataset.noticeId;
				if (id) {
					this.dismissSystemNotice(id);
				}
			});
		});

		this.refreshIcons();
	}

	private setupStreamDeckBridge(): void {
		if (!window.api || this.streamDeckBridgeInitialized) return;
		this.streamDeckBridgeInitialized = true;

		// 1. Toggle stream (iniciar / parar transmissão)
		window.api.onStreamDeckToggle(() => {
			if (this.p2pManager?.getIsStreaming()) {
				this.stopStreaming();
			} else {
				this.startStreaming();
			}
		});

		// 2. Consulta de estado de transmissão
		window.api.onStreamDeckGetState(() => {
			window.api.reportStreamShareState(this.p2pManager?.getIsStreaming() ?? false);
		});

		// 3. Consulta de lista de fontes de captura
		window.api.onStreamDeckGetSources(async () => {
			if (this.allSources.length === 0) {
				await this.refreshSources();
			}
			window.api.respondSources(
				this.allSources.map((s) => ({
					id: s.id,
					name: s.name,
					processName: s.processName,
					sourceType: s.sourceType,
					thumbnailUrl: s.thumbnailUrl,
				})),
				this.selectedSourceIndex,
			);
		});

		// 4. Seleção direta de fonte por índice
		window.api.onStreamDeckSelectSource((index: number) => {
			if (index >= 0 && index < this.allSources.length) {
				const source = this.allSources[index];
				this.leftSourcePicker?.setSelectedSource(source);
				this.onSourceSelected(source);
			}
		});

		// 5. Alternância sequencial de fontes (Cycle Source)
		window.api.onStreamDeckCycleSource?.(() => {
			if (this.allSources.length > 0) {
				const nextIndex = (this.selectedSourceIndex + 1) % this.allSources.length;
				const source = this.allSources[nextIndex];
				this.leftSourcePicker?.setSelectedSource(source);
				this.onSourceSelected(source);
				if (window.api.reportSources) {
					window.api.reportSources(
						this.allSources.map((s) => ({
							id: s.id,
							name: s.name,
							processName: s.processName,
							sourceType: s.sourceType,
							thumbnailUrl: s.thumbnailUrl,
						})),
						nextIndex,
					);
				}
			}
		});

		// 6. Consulta de modo de áudio
		window.api.onStreamDeckGetAudioMode?.(() => {
			const mode = this.getSelectedAudioMode();
			window.api.respondAudioMode(mode);
		});

		// 7. Configuração direta de modo de áudio
		window.api.onStreamDeckSetAudioMode?.((mode: AudioCaptureMode) => {
			const radio = document.querySelector(`input[name="audioMode"][value="${mode}"]`) as HTMLInputElement | null;
			if (radio) {
				radio.checked = true;
				document.querySelectorAll(".radio-card").forEach((c) => {
					const r = c.querySelector('input[type="radio"]') as HTMLInputElement | null;
					c.classList.toggle("active", r?.value === mode);
				});
				if (this.p2pManager?.getIsStreaming()) {
					const source = this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource();
					if (source) this.onSourceSelected(source);
				}
				window.api.reportAudioMode(mode);
			}
		});

		// 8. Alternância sequencial de modo de áudio (Cycle Audio Mode)
		window.api.onStreamDeckCycleAudioMode?.(() => {
			const modes: AudioCaptureMode[] = ["process", "system", "disabled"];
			const current = this.getSelectedAudioMode();
			const next = modes[(modes.indexOf(current) + 1) % modes.length];
			const radio = document.querySelector(`input[name="audioMode"][value="${next}"]`) as HTMLInputElement | null;
			if (radio) {
				radio.checked = true;
				document.querySelectorAll(".radio-card").forEach((c) => {
					const r = c.querySelector('input[type="radio"]') as HTMLInputElement | null;
					c.classList.toggle("active", r?.value === next);
				});
				if (this.p2pManager?.getIsStreaming()) {
					const source = this.leftSourcePicker?.getSelectedSource() ?? this.mainSourcePicker?.getSelectedSource();
					if (source) this.onSourceSelected(source);
				}
				window.api.reportAudioMode(next);
			}
		});

		// 9. Trazer o app para o primeiro plano (Launch Activity)
		window.api.onStreamDeckLaunchActivity?.(() => {
			window.api?.maximizeWindow?.();
		});
	}


	private updateHeaderUserInfo(): void {
		const user = getUser();
		if (!user) return;
		const headerUsername = document.getElementById("header-username");
		const headerAvatar = document.getElementById("header-user-avatar");
		const displayName = user.nickname || user.username;

		if (headerUsername) {
			headerUsername.textContent = displayName;
			headerUsername.title = user.nickname
				? `${user.nickname} (@${user.username}) ・ Menu da conta`
				: `@${user.username} ・ Menu da conta`;
		}
		if (headerAvatar) {
			this.renderUserAvatar(headerAvatar, user);
		}
	}

	private renderUserAvatar(
		container: HTMLElement,
		user: { username: string; nickname?: string; avatar?: string },
	): void {
		const displayName = user.nickname || user.username;
		const initial = (displayName && displayName.trim().length > 0) ? displayName.trim()[0].toUpperCase() : "?";

		container.innerHTML = "";
		if (user.avatar && user.avatar.trim().startsWith("http")) {
			const img = document.createElement("img");
			img.src = user.avatar.trim();
			img.alt = displayName;
			img.onerror = () => {
				img.remove();
				container.textContent = initial;
			};
			container.appendChild(img);
		} else {
			container.textContent = initial;
		}
	}


	private setupProfileSettings(): void {
		const modal = document.getElementById("modal-profile-settings");
		const btnClose = document.getElementById("btn-close-profile-modal");
		const btnCancel = document.getElementById("btn-cancel-profile-settings");
		const form = document.getElementById("form-profile-settings");
		const inputNick = document.getElementById("input-profile-nickname") as HTMLInputElement | null;
		const inputAvatar = document.getElementById("input-profile-avatar") as HTMLInputElement | null;
		const inputBanner = document.getElementById("input-profile-banner") as HTMLInputElement | null;
		const previewUsername = document.getElementById("profile-preview-username");
		const previewFallback = document.getElementById("profile-avatar-preview-fallback");
		const previewImg = document.getElementById("profile-avatar-preview-img") as HTMLImageElement | null;
		const previewBanner = document.getElementById("profile-banner-preview");
		const previewBadges = document.getElementById("profile-preview-badges");
		const rateBadge = document.getElementById("nickname-rate-badge");
		const rateText = document.getElementById("nickname-rate-text");
		const errorEl = document.getElementById("profile-settings-error");
		const successEl = document.getElementById("profile-settings-success");

		const updateRateBadge = (remaining: number, max = 6) => {
			if (rateText) rateText.textContent = `${remaining}/${max} trocas de apelido`;
			if (rateBadge) {
				rateBadge.classList.remove("warning", "danger");
				if (remaining === 0) rateBadge.classList.add("danger");
				else if (remaining <= 2) rateBadge.classList.add("warning");
			}
		};

		const renderBadges = () => {
			const user = getUser();
			if (previewBadges) previewBadges.innerHTML = this.renderProfileBadges(user?.badges, user?.badgeStats);
			const progressEl = document.getElementById("profile-badge-progress");
			if (progressEl) {
				progressEl.innerHTML = this.renderBadgeProgressHtml(user?.badgeStats);
				progressEl.classList.remove("hidden");
			}
			this.refreshIcons();
		};

		const updateLivePreview = () => {
			const user = getUser();
			if (!user) return;

			const nickVal = inputNick?.value.trim() || "";
			const avatarVal = inputAvatar?.value.trim() || "";
			const bannerVal = inputBanner?.value.trim() || "";

			const displayName = nickVal.length > 0 ? nickVal : user.username;
			if (inputNick) inputNick.placeholder = user.username;
			if (previewUsername) previewUsername.textContent = `@${user.username}`;
			if (previewFallback) previewFallback.textContent = displayName[0]?.toUpperCase() || "?";

			if (avatarVal.startsWith("http") && previewImg) {
				previewImg.onerror = () => {
					previewImg.classList.add("hidden");
					previewFallback?.classList.remove("hidden");
				};
				previewImg.onload = () => {
					previewImg.classList.remove("hidden");
					previewFallback?.classList.add("hidden");
				};
				previewImg.src = avatarVal;
			} else {
				previewImg?.classList.add("hidden");
				if (previewImg) previewImg.src = "";
				previewFallback?.classList.remove("hidden");
			}

			if (previewBanner) {
				previewBanner.style.backgroundImage = bannerVal.startsWith("http") ? `url("${bannerVal.replace(/"/g, "%22")}")` : "";
			}
		};

		// ── Apelido editável no próprio cartão ──
		// Mesmas regras da API: letras (com acentos), números, espaço, _ - . ; sem espaços repetidos
		const NICK_MAX = 24;
		const sanitizeNickname = (value: string): string =>
			value
				.replace(/[\u0000-\u001F\u007F-\u009F​-‍﻿]/g, "")
				.replace(/[^a-zA-Z0-9_\-.À-ÿĀ-ſЀ-ӿ぀-ヿ一-龯 ]/g, "")
				.replace(/ {2,}/g, " ")
				.replace(/^ +/, "")
				.slice(0, NICK_MAX);

		let nickBeforeEdit = "";
		inputNick?.addEventListener("focus", () => {
			nickBeforeEdit = inputNick.value;
		});
		inputNick?.addEventListener("input", () => {
			const pos = inputNick.selectionStart ?? inputNick.value.length;
			const clean = sanitizeNickname(inputNick.value);
			if (clean !== inputNick.value) {
				const removed = inputNick.value.length - clean.length;
				inputNick.value = clean;
				const caret = Math.max(0, pos - removed);
				inputNick.setSelectionRange(caret, caret);
			}
			updateLivePreview();
		});
		inputNick?.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				inputNick.blur();
			} else if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				inputNick.value = nickBeforeEdit;
				updateLivePreview();
				inputNick.blur();
			}
		});
		inputNick?.addEventListener("blur", () => {
			inputNick.value = inputNick.value.trim();
			updateLivePreview();
		});

		// ── Modal de imagem (foto ou banner) ──
		const imgModal = document.getElementById("modal-profile-image");
		const imgTitle = document.getElementById("profile-image-title");
		const imgPreview = document.getElementById("profile-image-preview");
		const imgUrl = document.getElementById("input-profile-image-url") as HTMLInputElement | null;
		const imgStatus = document.getElementById("profile-image-status");
		const btnImgApply = document.getElementById("btn-apply-profile-image") as HTMLButtonElement | null;
		const btnImgRemove = document.getElementById("btn-remove-profile-image");
		const IMG_HINT = "PNG, JPG, GIF ou WebP. Use o link direto da imagem.";
		let imgTarget: HTMLInputElement | null = null;
		let imgCheckToken = 0;

		const setImgStatus = (text: string, kind: "hint" | "ok" | "error" = "hint") => {
			if (!imgStatus) return;
			imgStatus.textContent = text;
			imgStatus.classList.toggle("status-ok", kind === "ok");
			imgStatus.classList.toggle("status-error", kind === "error");
		};

		// Só libera "Aplicar" depois que a imagem carrega de fato
		const checkImageUrl = () => {
			const url = imgUrl?.value.trim() ?? "";
			const token = ++imgCheckToken;
			if (btnImgApply) btnImgApply.disabled = true;
			if (imgPreview) {
				imgPreview.style.backgroundImage = "";
				imgPreview.classList.remove("has-image");
			}
			if (!url) {
				setImgStatus(IMG_HINT);
				return;
			}
			let parsed: URL | null = null;
			try {
				parsed = new URL(url);
			} catch {}
			if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
				setImgStatus("Link inválido. Ele deve começar com https://", "error");
				return;
			}
			setImgStatus("Carregando imagem...");
			const probe = document.createElement("img");
			probe.onload = () => {
				if (token !== imgCheckToken) return;
				if (imgPreview) {
					imgPreview.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
					imgPreview.classList.add("has-image");
				}
				setImgStatus("Imagem carregada.", "ok");
				if (btnImgApply) btnImgApply.disabled = false;
			};
			probe.onerror = () => {
				if (token !== imgCheckToken) return;
				setImgStatus("Não foi possível carregar essa imagem. Verifique se é um link direto.", "error");
			};
			probe.src = url;
		};

		const openImageModal = (kind: "avatar" | "banner") => {
			imgTarget = kind === "avatar" ? inputAvatar : inputBanner;
			if (imgTitle) imgTitle.textContent = kind === "avatar" ? "Foto de Perfil" : "Banner do Perfil";
			imgPreview?.classList.toggle("is-avatar", kind === "avatar");
			imgPreview?.classList.toggle("is-banner", kind === "banner");
			const current = imgTarget?.value.trim() ?? "";
			if (imgUrl) imgUrl.value = current;
			btnImgRemove?.classList.toggle("hidden", !current);
			checkImageUrl();
			this.showModal(imgModal);
			this.refreshIcons();
			setTimeout(() => imgUrl?.focus(), 50);
		};
		const closeImageModal = () => this.hideModalAnimated(imgModal);
		const applyImage = (value: string) => {
			if (imgTarget) imgTarget.value = value;
			updateLivePreview();
			closeImageModal();
		};

		previewBanner?.addEventListener("click", () => openImageModal("banner"));
		document.getElementById("btn-edit-profile-avatar")?.addEventListener("click", () => openImageModal("avatar"));
		imgUrl?.addEventListener("input", checkImageUrl);
		imgUrl?.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && btnImgApply && !btnImgApply.disabled) {
				e.preventDefault();
				btnImgApply.click();
			}
		});
		btnImgApply?.addEventListener("click", () => applyImage(imgUrl?.value.trim() ?? ""));
		btnImgRemove?.addEventListener("click", () => applyImage(""));
		document.getElementById("btn-cancel-profile-image")?.addEventListener("click", closeImageModal);
		document.getElementById("btn-close-profile-image")?.addEventListener("click", closeImageModal);
		imgModal?.addEventListener("click", (e) => {
			if (e.target === imgModal) closeImageModal();
		});

		// ── Abrir / fechar / salvar ──
		const openModal = async () => {
			const user = getUser();
			if (!user) return;

			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}

			if (inputNick) inputNick.value = user.nickname || "";
			if (inputAvatar) inputAvatar.value = user.avatar || "";
			if (inputBanner) inputBanner.value = user.banner || "";

			const discordActions = document.getElementById("discord-profile-actions");
			if (discordActions) {
				if (user.discordId) {
					discordActions.classList.remove("hidden");
				} else {
					discordActions.classList.add("hidden");
				}
			}

			updateLivePreview();
			renderBadges();
			this.showModal(modal);

			// Limites de troca de apelido e insígnias atualizadas vêm do backend
			try {
				const profileData = await getProfile();
				if (profileData.ok && profileData.user) {
					renderBadges();
					if (profileData.remainingNicknameChanges !== undefined) {
						updateRateBadge(profileData.remainingNicknameChanges, profileData.maxNicknameChangesPerHour || 6);
					}
				}
			} catch (err) {
				console.warn("[App] Erro ao obter perfil atualizado:", err);
			}
		};

		const closeModal = () => {
			this.hideModalAnimated(modal);
			closeImageModal();
			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}
		};

		document.getElementById("btn-open-profile")?.addEventListener("click", openModal);
		btnClose?.addEventListener("click", closeModal);
		btnCancel?.addEventListener("click", closeModal);

		document.getElementById("btn-use-discord-avatar")?.addEventListener("click", () => {
			const user = getUser();
			if (user?.discordAvatar && inputAvatar) {
				inputAvatar.value = user.discordAvatar;
				updateLivePreview();
			}
		});

		document.getElementById("btn-use-discord-banner")?.addEventListener("click", () => {
			const user = getUser();
			if (user?.discordBanner && inputBanner) {
				inputBanner.value = user.discordBanner;
				updateLivePreview();
			}
		});

		document.getElementById("btn-remove-avatar")?.addEventListener("click", () => {
			if (inputAvatar) {
				inputAvatar.value = "";
				updateLivePreview();
			}
		});

		document.getElementById("btn-remove-banner")?.addEventListener("click", () => {
			if (inputBanner) {
				inputBanner.value = "";
				updateLivePreview();
			}
		});

		form?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const nickname = inputNick?.value.trim();
			const avatar = inputAvatar?.value.trim();
			const banner = inputBanner?.value.trim();

			if (errorEl) errorEl.textContent = "";
			if (successEl) {
				successEl.textContent = "";
				successEl.classList.add("hidden");
			}

			if (nickname && nickname.length < 2) {
				if (errorEl) errorEl.textContent = "O apelido precisa ter pelo menos 2 caracteres.";
				return;
			}

			this.setAuthLoading("btn-save-profile-settings", true);

			const result = await updateProfile({
				nickname: nickname !== undefined ? nickname : undefined,
				avatar: avatar !== undefined ? avatar : undefined,
				banner: banner !== undefined ? banner : undefined,
			});

			this.setAuthLoading("btn-save-profile-settings", false);

			if (!result.ok) {
				if (errorEl) errorEl.textContent = result.error ?? "Erro ao salvar perfil.";
				return;
			}

			if (result.remainingNicknameChanges !== undefined) {
				updateRateBadge(result.remainingNicknameChanges, result.maxNicknameChangesPerHour || 6);
			}

			if (successEl) {
				successEl.textContent = "Perfil atualizado com sucesso!";
				successEl.classList.remove("hidden");
			}

			this.updateHeaderUserInfo();
			this.refreshUsersList();

			setTimeout(() => {
				closeModal();
			}, 900);
		});
	}

	// ------------------------------------------------------------------------------------------------------------------------------
	//  MINI PERFIL FLUTUANTE (POPOVER LATERAL DIREITO)
	// ------------------------------------------------------------------------------------------------------------------------------
	private async openChatUserProfile(
		chatUser: { id: string; username: string; nickname?: string; avatar?: string | null },
		targetEl: HTMLElement,
	): Promise<void> {
		const token = getToken();
		const currentUser = getUser();
		const isSelf = currentUser && (currentUser.id === chatUser.id || currentUser.username === chatUser.username);
		const friendMatch = this.friends.find(
			(f) => f.id === chatUser.id || f.username === chatUser.username,
		);

		const initialData = isSelf && currentUser
			? currentUser
			: friendMatch
				? {
						id: friendMatch.id,
						username: friendMatch.username,
						nickname: friendMatch.nickname,
						avatar: friendMatch.avatar,
						banner: friendMatch.banner,
						isOnline: friendMatch.isOnline,
						badges: friendMatch.badges,
						badgeStats: friendMatch.badgeStats,
					}
				: {
						id: chatUser.id,
						username: chatUser.username,
						nickname: chatUser.nickname,
						avatar: chatUser.avatar || undefined,
					};

		this.showUserMiniProfile(initialData, targetEl);

		if (token && (chatUser.id || chatUser.username)) {
			try {
				const res = await window.api.apiRequest({
					endpoint: `/api/users/profile/${encodeURIComponent(chatUser.id || chatUser.username)}`,
					method: "GET",
					token,
				});
				const payload = res?.data as {
					user?: {
						id: string;
						username: string;
						nickname?: string;
						avatar?: string;
						banner?: string;
						isOnline?: boolean;
						badges?: BadgeId[];
						badgeStats?: BadgeStats;
					};
				} | undefined;
				if (res?.ok && payload?.user && this.activeMiniProfileUserId === initialData.id) {
					this.showUserMiniProfile(payload.user, targetEl);
				}
			} catch {
				// mantém dados iniciais se a requisição falhar
			}
		}
	}

	private setupMiniProfilePopover(): void {
		const popover = document.getElementById("user-mini-profile-popover");
		const btnClose = document.getElementById("btn-close-mini-profile");

		btnClose?.addEventListener("click", () => {
			this.hideUserMiniProfile();
		});

		document.addEventListener("click", (e) => {
			const target = e.target as HTMLElement;
			if (popover && !popover.classList.contains("hidden")) {
				if (
					!popover.contains(target) &&
					!target.closest(".user-card") &&
					!target.closest(".friend-card") &&
					!target.closest(".chat-msg-avatar") &&
					!target.closest(".chat-msg-sender") &&
					!target.closest(".chat-mention-pill")
				) {
					this.hideUserMiniProfile();
				}
			}
		});

		window.addEventListener("keydown", (e) => {
			if (e.key === "Escape") {
				this.hideUserMiniProfile();
			}
		});
	}

	private showUserMiniProfile(
		userData: {
			id: string;
			username: string;
			nickname?: string;
			avatar?: string;
			banner?: string;
			isOnline?: boolean;
			badges?: BadgeId[];
			badgeStats?: BadgeStats;
		},
		targetEl: HTMLElement,
	): void {
		const popover = document.getElementById("user-mini-profile-popover");
		if (!popover) return;

		this.activeMiniProfileUserId = userData.id;

		const currentUser = getUser();
		const isSelf = userData.id === currentUser?.id || userData.username === currentUser?.username;
		const displayName = userData.nickname ? userData.nickname : userData.username;
		const initial = (displayName && displayName.length > 0) ? displayName[0].toUpperCase() : "?";

		const bannerEl = document.getElementById("user-mini-banner");
		if (bannerEl) {
			if (userData.banner && userData.banner.trim().startsWith("http")) {
				bannerEl.style.backgroundImage = `url("${this.escapeHtml(userData.banner.trim())}")`;
			} else {
				bannerEl.style.backgroundImage = "";
			}
		}

		const avatarEl = document.getElementById("user-mini-avatar");
		if (avatarEl) {
			if (userData.avatar && userData.avatar.trim().startsWith("http")) {
				avatarEl.innerHTML = `<img src="${this.escapeHtml(userData.avatar.trim())}" alt="${this.escapeHtml(displayName)}" onerror="this.remove(); this.parentElement.textContent='${initial}';" />`;
			} else {
				avatarEl.textContent = initial;
			}
		}

		const statusDot = document.getElementById("user-mini-status-dot");
		if (statusDot) {
			if (userData.isOnline === false) {
				statusDot.className = "user-mini-status-dot offline";
				statusDot.title = "Offline";
			} else {
				statusDot.className = "user-mini-status-dot online";
				statusDot.title = "Online";
			}
		}

		const badgesEl = document.getElementById("user-mini-badges");
		if (badgesEl) {
			// No próprio perfil, usa as insígnias da sessão se esta cópia do usuário vier sem elas
			const badges = userData.badges ?? (isSelf ? currentUser?.badges : undefined);
			const badgeStats = userData.badgeStats ?? (isSelf ? currentUser?.badgeStats : undefined);
			badgesEl.innerHTML = this.renderProfileBadges(badges, badgeStats);
		}
		const miniProgressEl = document.getElementById("user-mini-badge-progress");
		if (miniProgressEl) {
			if (isSelf) {
				const badgeStats = userData.badgeStats ?? currentUser?.badgeStats;
				miniProgressEl.innerHTML = this.renderBadgeProgressHtml(badgeStats);
				miniProgressEl.classList.remove("hidden");
			} else {
				miniProgressEl.innerHTML = "";
				miniProgressEl.classList.add("hidden");
			}
		}

		const nameEl = document.getElementById("user-mini-display-name");
		if (nameEl) nameEl.textContent = displayName;

		const userEl = document.getElementById("user-mini-username");
		if (userEl) userEl.textContent = `@${userData.username}`;

		const nickValEl = document.getElementById("user-mini-nick-val");
		if (nickValEl) nickValEl.textContent = `${userData.username}`;

		const idValEl = document.getElementById("user-mini-id-val");
		if (idValEl) idValEl.textContent = userData.id;

		const btnCopyNick = document.getElementById("btn-copy-mini-nick");
		if (btnCopyNick) {
			btnCopyNick.onclick = () => {
				navigator.clipboard.writeText(userData.username);
				btnCopyNick.classList.add("copied");
				btnCopyNick.innerHTML = `<i data-lucide="check"></i> <span>Copiado!</span>`;
				this.refreshIcons();
				setTimeout(() => {
					btnCopyNick.classList.remove("copied");
					btnCopyNick.innerHTML = `<i data-lucide="copy"></i> <span>Copiar</span>`;
					this.refreshIcons();
				}, 1500);
			};
		}

		const btnCopyId = document.getElementById("btn-copy-mini-id");
		if (btnCopyId) {
			btnCopyId.onclick = () => {
				navigator.clipboard.writeText(userData.id);
				btnCopyId.classList.add("copied");
				btnCopyId.innerHTML = `<i data-lucide="check"></i> <span>Copiado!</span>`;
				this.refreshIcons();
				setTimeout(() => {
					btnCopyId.classList.remove("copied");
					btnCopyId.innerHTML = `<i data-lucide="copy"></i> <span>Copiar</span>`;
					this.refreshIcons();
				}, 1500);
			};
		}

		const actionsEl = document.getElementById("user-mini-actions");
		if (actionsEl) {
			if (isSelf) {
				actionsEl.innerHTML = `
					<button type="button" id="btn-mini-edit-profile" class="btn btn-secondary btn-sm">
						<i data-lucide="user-cog"></i>
						<span>Editar Meu Perfil</span>
					</button>
				`;
				document.getElementById("btn-mini-edit-profile")?.addEventListener("click", () => {
					this.hideUserMiniProfile();
					document.getElementById("btn-open-profile")?.click();
				});
			} else {
				const isFriend = this.friends.some((f) => f.id === userData.id || f.username === userData.username);
				const incomingReq = this.friendRequests.find((r) => r.fromUserId === userData.id || r.fromUsername === userData.username);
				const requestSent = this.sentFriendRequestUserIds.has(userData.id);

				let actionButtons = "";

				if (incomingReq) {
					actionButtons += `
						<div class="user-mini-actions-row">
							<button type="button" id="btn-mini-accept-friend" class="btn btn-primary btn-sm">
								<i data-lucide="user-check"></i>
								<span>Aceitar Pedido</span>
							</button>
							<button type="button" id="btn-mini-reject-friend" class="btn btn-danger-ghost btn-sm" title="Recusar pedido">
								<i data-lucide="x"></i>
								<span>Recusar</span>
							</button>
						</div>
					`;
				} else if (isFriend) {
					actionButtons += `
						<div class="user-mini-friend-badge">
							<i data-lucide="user-check"></i>
							<span>Vocês são amigos</span>
						</div>
					`;
				} else {
					actionButtons += `
						<button type="button" id="btn-mini-add-friend" class="btn ${this.currentRoom ? "btn-secondary" : "btn-primary"} btn-sm" ${requestSent ? "disabled" : ""}>
							<i data-lucide="${requestSent ? "check" : "user-plus"}"></i>
							<span>${requestSent ? "Pedido Enviado" : "Adicionar Amigo"}</span>
						</button>
					`;
				}

				if (this.currentRoom) {
					actionButtons += `
						<button type="button" id="btn-mini-invite-room" class="btn btn-primary btn-sm">
							<i data-lucide="radio"></i>
							<span>Convidar para Sala</span>
						</button>
					`;
				}

				actionsEl.innerHTML = actionButtons;

				// 1. Ação de Aceitar Pedido no perfil
				document.getElementById("btn-mini-accept-friend")?.addEventListener("click", async () => {
					const btnAccept = document.getElementById("btn-mini-accept-friend") as HTMLButtonElement | null;
					const btnReject = document.getElementById("btn-mini-reject-friend") as HTMLButtonElement | null;
					if (btnAccept) {
						btnAccept.disabled = true;
						btnAccept.innerHTML = `<i data-lucide="loader-2" class="spin"></i>`;
						this.refreshIcons();
					}
					if (btnReject) btnReject.disabled = true;

					const reqUserId = incomingReq?.fromUserId || userData.id;
					const res = await acceptFriendRequest(reqUserId);
					if (res.ok) {
						await this.refreshFriends();
						this.showUserMiniProfile(userData, targetEl);
					} else {
						if (btnAccept) {
							btnAccept.disabled = false;
							btnAccept.innerHTML = `<span>Erro ao aceitar</span>`;
						}
						if (btnReject) btnReject.disabled = false;
					}
				});

				// 2. Ação de Recusar Pedido no perfil
				document.getElementById("btn-mini-reject-friend")?.addEventListener("click", async () => {
					const reqUserId = incomingReq?.fromUserId || userData.id;
					this.hideUserMiniProfile();
					void this.optimisticDismissFriendRequest(reqUserId);
				});

				// 3. Ação de Enviar Pedido de Amizade no perfil
				document.getElementById("btn-mini-add-friend")?.addEventListener("click", async () => {
					const btn = document.getElementById("btn-mini-add-friend") as HTMLButtonElement | null;
					if (!btn || btn.disabled) return;
					btn.disabled = true;
					btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> <span>Enviando...</span>`;
					this.refreshIcons();

					const res = await sendFriendRequest(userData.username || userData.id);
					if (res.ok) {
						btn.innerHTML = `<i data-lucide="check"></i> <span>Pedido Enviado!</span>`;
						this.sentFriendRequestUserIds.add(userData.id);
						this.refreshIcons();
						await this.refreshFriends();
					} else {
						btn.innerHTML = `<span>${this.escapeHtml(res.error || "Erro ao adicionar")}</span>`;
						setTimeout(() => {
							if (btn && !this.sentFriendRequestUserIds.has(userData.id)) {
								btn.disabled = false;
								btn.innerHTML = `<i data-lucide="user-plus"></i> <span>Adicionar Amigo</span>`;
								this.refreshIcons();
							}
						}, 2500);
					}
				});

				// 4. Ação de Convidar para Sala
				if (this.currentRoom) {
					document.getElementById("btn-mini-invite-room")?.addEventListener("click", async () => {
						const btn = document.getElementById("btn-mini-invite-room") as HTMLButtonElement | null;
						if (btn) {
							btn.disabled = true;
							btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i>`;
							this.refreshIcons();
						}
						const res = await inviteFriendToRoom(userData.id, this.currentRoom!.roomId);
						if (btn) {
							if (res.ok) {
								btn.innerHTML = `<i data-lucide="check"></i> <span>Convite Enviado!</span>`;
							} else {
								btn.innerHTML = `<span>${this.escapeHtml(res.error || "Erro ao convidar")}</span>`;
							}
							this.refreshIcons();
							setTimeout(() => {
								if (btn) {
									btn.disabled = false;
									btn.innerHTML = `<i data-lucide="radio"></i> <span>Convidar para Sala</span>`;
									this.refreshIcons();
								}
							}, 2000);
						}
					});
				}
			}
		}

		this.appendDevBadgeActions(userData, targetEl);

		popover.classList.remove("hidden");
		this.refreshIcons();

		// Posiciona à direita do targetEl, flutuando sem colisão com o que está atrás
		const targetRect = targetEl.getBoundingClientRect();
		const popoverRect = popover.getBoundingClientRect();
		const popoverWidth = popoverRect.width || 290;
		const popoverHeight = popoverRect.height || 300;

		let left = targetRect.right + 12;
		if (left + popoverWidth > window.innerWidth - 12) {
			left = Math.max(12, targetRect.left - popoverWidth - 12);
		}

		let top = targetRect.top - 16;
		if (top + popoverHeight > window.innerHeight - 16) {
			top = window.innerHeight - popoverHeight - 16;
		}
		if (top < 16) top = 16;

		popover.style.left = `${left}px`;
		popover.style.top = `${top}px`;
	}

	private setupBetaFeaturesHelper(): void {
		(window as any).setShiroTestMode = (enable: boolean) => {
			try {
				if (enable) localStorage.setItem("shiro_test_mode", "true");
				else localStorage.removeItem("shiro_test_mode");
			} catch {}
			this.updateBetaFeatures();
			console.log(`[Shiro] Modo Teste / Beta ${enable ? "ATIVADO" : "DESATIVADO"}`);
		};
		this.updateBetaFeatures();
	}

	private isViewerDeveloper(): boolean {
		const me = getUser();
		return !!me && DEVELOPER_IDS.includes(me.id);
	}

	/**
	 * Retorna se o usuário/ambiente está em modo de teste/dev (onde recursos beta são liberados).
	 */
	public isTestMode(): boolean {
		if (this.isDev) return true;
		try {
			if (localStorage.getItem("shiro_test_mode") === "true") return true;
		} catch {}
		return false;
	}

	/**
	 * Atualiza elementos vinculados ao sistema de recursos Beta / Modo Teste.
	 * Elementos com [data-beta-feature] ficam bloqueados no build final para usuários comuns,
	 * exibindo a tarja flutuante "Em breve" ao passar o mouse.
	 * No modo dev, a tarja some e o recurso funciona normalmente.
	 */
	public updateBetaFeatures(): void {
		const inTestMode = this.isTestMode();
		const betaElements = document.querySelectorAll<HTMLElement>("[data-beta-feature]");
		for (const el of betaElements) {
			if (inTestMode) {
				el.classList.remove("feature-beta-locked");
				el.removeAttribute("disabled");
				el.removeAttribute("aria-disabled");
				const originalTitle = el.getAttribute("data-original-title");
				if (originalTitle) {
					el.setAttribute("title", originalTitle);
					el.removeAttribute("data-original-title");
				}
			} else {
				el.classList.add("feature-beta-locked");
				el.setAttribute("aria-disabled", "true");
				const currentTitle = el.getAttribute("title");
				if (currentTitle) {
					el.setAttribute("data-original-title", currentTitle);
					el.removeAttribute("title");
					el.removeAttribute("data-tooltip");
				}
			}
		}
	}

	/** HTML das insígnias de um perfil (tooltip mostra a última contagem das estatísticas) */
	private renderProfileBadges(badges: BadgeId[] | undefined, stats: BadgeStats | undefined): string {
		if (!badges?.length) return "";
		const viewerIsDev = this.isViewerDeveloper();
		return (Object.keys(BADGE_DEFS) as BadgeId[])
			.filter((id) => badges.includes(id))
			.map((id) => {
				const def = BADGE_DEFS[id];
				const tooltip = this.escapeHtml(`${def.name} — ${def.describe(stats, viewerIsDev)}`);
				return `<span class="profile-badge profile-badge-${id}" data-tooltip="${tooltip}" data-tooltip-pos="bottom" aria-label="${tooltip}">
					<i data-lucide="${def.icon}"></i>
				</span>`;
			})
			.join("");
	}

	/** HTML das barras de progresso das insígnias (exibido em seção própria no perfil) */
	private renderBadgeProgressHtml(stats: BadgeStats | undefined): string {
		const streamSec = stats?.streamSeconds ?? 0;
		const roomsCreated = stats?.roomsCreated ?? 0;
		const friendsCount = stats?.friendsCount ?? 0;
		const items = [
			{
				label: "24/7 (Live)",
				meta: `${formatStreamTime(streamSec)} / 24h`,
				pct: Math.min(100, Math.round((streamSec / 86400) * 100)),
			},
			{
				label: "Construtor Civil",
				meta: `${roomsCreated} / 50 salas`,
				pct: Math.min(100, Math.round((roomsCreated / 50) * 100)),
			},
			{
				label: "Vizinhança",
				meta: `${friendsCount} / 20 amigos`,
				pct: Math.min(100, Math.round((friendsCount / 20) * 100)),
			},
		];

		return `
			<div class="badge-progress-title">Progresso das Insígnias</div>
			<div class="badge-progress-grid">
				${items
					.map(
						(it) => `
					<div class="badge-progress-row">
						<div class="badge-progress-meta">
							<span title="${this.escapeHtml(it.label)}">${this.escapeHtml(it.label)}</span>
							<span class="${it.pct >= 100 ? "done" : ""}">${it.pct >= 100 ? "Conquistada ✓" : this.escapeHtml(it.meta)}</span>
						</div>
						<div class="badge-progress-track">
							<div class="badge-progress-fill ${it.pct >= 100 ? "done" : ""}" style="width: ${it.pct}%"></div>
						</div>
					</div>`,
					)
					.join("")}
			</div>`;
	}

	/** Desenvolvedores veem no mini perfil o botão para dar/remover a insígnia Beta Tester */
	private appendDevBadgeActions(
		userData: { id: string; username: string; badges?: BadgeId[]; badgeStats?: BadgeStats },
		targetEl: HTMLElement,
	): void {
		const actionsEl = document.getElementById("user-mini-actions");
		if (!actionsEl || !this.isViewerDeveloper()) return;

		const hasBeta = userData.badges?.includes("beta-tester") ?? false;
		const row = document.createElement("div");
		row.className = "user-mini-dev-actions";
		row.innerHTML = `
			<button type="button" class="btn btn-ghost btn-sm btn-dev-badge">
				<i data-lucide="flask-conical"></i>
				<span>${hasBeta ? "Remover Beta Tester" : "Dar insígnia Beta Tester"}</span>
			</button>`;
		actionsEl.appendChild(row);

		const btn = row.querySelector<HTMLButtonElement>(".btn-dev-badge")!;
		btn.addEventListener("click", async () => {
			btn.disabled = true;
			const res = await setUserBadge(userData.id, "beta-tester", !hasBeta);
			if (!res.ok) {
				btn.disabled = false;
				void this.showAlert(res.error || "Erro ao atualizar insígnia.");
				return;
			}

			// Atualiza as cópias locais do usuário e reabre o mini perfil com as insígnias novas
			const apply = (u: { id: string; badges?: BadgeId[]; badgeStats?: BadgeStats }) => {
				if (u.id !== userData.id) return;
				u.badges = res.badges;
				u.badgeStats = res.badgeStats ?? u.badgeStats;
			};
			this.onlineUsers.forEach(apply);
			this.friends.forEach(apply);
			const updated = { ...userData, badges: res.badges, badgeStats: res.badgeStats ?? userData.badgeStats };
			if (targetEl.isConnected) this.showUserMiniProfile(updated, targetEl);
		});
	}

	private hideUserMiniProfile(): void {
		const popover = document.getElementById("user-mini-profile-popover");
		if (popover) popover.classList.add("hidden");
		this.activeMiniProfileUserId = null;
		document.querySelectorAll(".user-card.selected, .friend-card.selected").forEach((c) => c.classList.remove("selected"));
	}

	public addSystemNotice(notice: { title: string; message: string; type?: "info" | "warning" | "update"; date?: string }): void {
		const newNotice: SystemNotice = {
			id: `sys-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
			title: notice.title,
			message: notice.message,
			type: notice.type || "info",
			date: notice.date || "Agora",
		};
		this.systemNotices.unshift(newNotice);
		if (this.systemNotices.length > 50) {
			this.systemNotices.length = 50;
		}
		this.renderNotifications();
	}

	private setupSystemNoticeToast(): void {
		const btnDismiss = document.getElementById("btn-dismiss-system-toast");
		const toast = document.getElementById("toast-system-notice");
		const toastContent = document.getElementById("toast-system-notice-content");

		btnDismiss?.addEventListener("click", (e) => {
			e.stopPropagation();
			toast?.classList.add("hidden");
		});

		toastContent?.addEventListener("click", () => {
			toast?.classList.add("hidden");
			const popover = document.getElementById("notifications-popover");
			if (popover) {
				popover.classList.remove("hidden");
				const systemTab = document.querySelector<HTMLButtonElement>('.notif-filter-tab[data-filter="system"]');
				if (systemTab) systemTab.click();
			}
		});
	}

	public showSystemNoticeToast(notice: SystemNotice): void {
		const toast = document.getElementById("toast-system-notice");
		const titleEl = document.getElementById("toast-system-title");
		const msgEl = document.getElementById("toast-system-msg");
		const badgeEl = document.getElementById("toast-system-badge");
		const iconEl = document.getElementById("toast-system-notice-icon");

		if (!toast || !titleEl || !msgEl) return;

		titleEl.textContent = notice.title;
		msgEl.textContent = notice.message;

		if (badgeEl && iconEl) {
			if (notice.type === "warning") {
				badgeEl.textContent = "ALERTA";
				badgeEl.style.background = "linear-gradient(135deg, #f59e0b, #d97706)";
				iconEl.style.background = "linear-gradient(135deg, #f59e0b, #d97706)";
				iconEl.innerHTML = `<i data-lucide="alert-triangle"></i>`;
			} else if (notice.type === "update") {
				badgeEl.textContent = "NOVIDADE";
				badgeEl.style.background = "linear-gradient(135deg, #a855f7, #7c3aed)";
				iconEl.style.background = "linear-gradient(135deg, #a855f7, #7c3aed)";
				iconEl.innerHTML = `<i data-lucide="sparkles"></i>`;
			} else {
				badgeEl.textContent = "COMUNICADO";
				badgeEl.style.background = "linear-gradient(135deg, #3b82f6, #1d4ed8)";
				iconEl.style.background = "linear-gradient(135deg, #3b82f6, #1d4ed8)";
				iconEl.innerHTML = `<i data-lucide="info"></i>`;
			}
		}

		toast.classList.remove("hidden");
		playUiSound("notification");
		this.refreshIcons();

		setTimeout(() => {
			if (titleEl.textContent === notice.title) {
				toast.classList.add("hidden");
			}
		}, 12000);
	}

	private setupCreateNoticeModal(): void {
		const modal = document.getElementById("modal-create-notice");
		const btnOpen = document.getElementById("btn-open-create-notice");
		const btnClose = document.getElementById("btn-close-create-notice-modal");
		const btnCancel = document.getElementById("btn-cancel-create-notice");
		const form = document.getElementById("form-create-notice") as HTMLFormElement | null;
		const inputTitle = document.getElementById("input-notice-title") as HTMLInputElement | null;
		const inputMessage = document.getElementById("input-notice-message") as HTMLTextAreaElement | null;
		const checkPopup = document.getElementById("check-notice-popup") as HTMLInputElement | null;
		const checkOS = document.getElementById("check-notice-os") as HTMLInputElement | null;

		const closeModal = () => {
			modal?.classList.add("hidden");
			form?.reset();
		};

		btnOpen?.addEventListener("click", () => {
			const currentUser = getUser();
			if (!currentUser || currentUser.id !== DEV_ADMIN_ID) {
				void this.showAlert("Acesso exclusivo do Desenvolvedor.");
				return;
			}
			document.getElementById("notifications-popover")?.classList.add("hidden");
			modal?.classList.remove("hidden");
			inputTitle?.focus();
			this.refreshIcons();
		});

		btnClose?.addEventListener("click", closeModal);
		btnCancel?.addEventListener("click", closeModal);

		form?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const currentUser = getUser();
			if (!currentUser || currentUser.id !== DEV_ADMIN_ID) {
				void this.showAlert("Ação não autorizada. Apenas o desenvolvedor pode lançar comunicados.");
				return;
			}

			const title = inputTitle?.value.trim() || "";
			const message = inputMessage?.value.trim() || "";
			const typeEl = form.querySelector<HTMLInputElement>('input[name="noticeType"]:checked');
			const type = (typeEl?.value as "info" | "warning" | "update") || "info";

			if (!title || !message) return;

			const notice: SystemNotice = {
				id: `sys-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
				title,
				message,
				type,
				date: "Agora",
			};

			// 1. Registra localmente no aplicativo
			this.addSystemNotice(notice);

			// 2. Se habilitado, dispara toast popup imediato na tela
			if (checkPopup?.checked) {
				this.showSystemNoticeToast(notice);
			}

			// 3. Se habilitado, dispara notificação nativa do Windows
			if (checkOS?.checked && "Notification" in window) {
				try {
					if (Notification.permission === "granted") {
						new Notification(title, {
							body: message,
						});
					} else if (Notification.permission !== "denied") {
						Notification.requestPermission().then((perm) => {
							if (perm === "granted") {
								new Notification(title, {
									body: message,
								});
							}
						});
					}
				} catch (err) {
					console.warn("[App] Notificação nativa não suportada ou bloqueada:", err);
				}
			}

			// 4. Propagação via WebRTC P2P DataChannel para todos os peers conectados
			this.p2pManager?.broadcastNotice(notice);

			// 5. Tenta enviar para o backend API para persistência global
			const token = getToken();
			if (window.api && token) {
				window.api.apiRequest?.({
					endpoint: "/api/system/notice",
					method: "POST",
					token,
					body: notice,
				}).catch(() => {
					// Fallback silencioso se a rota no backend não estiver criada ainda
				});
			}

			closeModal();
		});
	}

	private attachVideoZoomPan(card: HTMLElement, video: HTMLVideoElement): void {
		if (card.dataset.zoomBound === "1") return;
		card.dataset.zoomBound = "1";

		let scale = 1;
		let tx = 0;
		let ty = 0;
		let isPanning = false;
		let startX = 0;
		let startY = 0;
		let didPan = false;

		const zoomPill = document.createElement("button");
		zoomPill.type = "button";
		zoomPill.className = "stream-zoom-pill hidden";
		zoomPill.title = "Clique para resetar o zoom (1x)";
		card.appendChild(zoomPill);

		const applyTransform = () => {
			if (scale <= 1.01) {
				scale = 1;
				tx = 0;
				ty = 0;
				video.style.transform = "";
				video.style.transformOrigin = "";
				card.classList.remove("is-zoomed");
				zoomPill.classList.add("hidden");
				return;
			}
			const rect = card.getBoundingClientRect();
			const maxX = (rect.width * (scale - 1)) / 2;
			const maxY = (rect.height * (scale - 1)) / 2;
			tx = Math.max(-maxX, Math.min(maxX, tx));
			ty = Math.max(-maxY, Math.min(maxY, ty));
			video.style.transformOrigin = "center center";
			video.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
			card.classList.add("is-zoomed");
			zoomPill.textContent = `${scale.toFixed(1)}x • Resetar`;
			zoomPill.classList.remove("hidden");
		};

		zoomPill.addEventListener("click", (e) => {
			e.stopPropagation();
			scale = 1;
			tx = 0;
			ty = 0;
			applyTransform();
		});

		card.addEventListener(
			"wheel",
			(e) => {
				if (!video.srcObject) return;
				if ((e.target as HTMLElement).closest(".stream-card-header, .stream-zoom-pill")) return;
				e.preventDefault();
				e.stopPropagation();
				const delta = e.deltaY < 0 ? 0.25 : -0.25;
				scale = Math.max(1, Math.min(4, Number((scale + delta).toFixed(2))));
				applyTransform();
			},
			{ passive: false },
		);

		card.addEventListener("mousedown", (e) => {
			if (scale <= 1 || e.button !== 0) return;
			if ((e.target as HTMLElement).closest("button, input, .stream-card-header")) return;
			isPanning = true;
			didPan = false;
			startX = e.clientX - tx;
			startY = e.clientY - ty;
			card.classList.add("is-panning");
		});

		window.addEventListener("mousemove", (e) => {
			if (!isPanning) return;
			const nextTx = e.clientX - startX;
			const nextTy = e.clientY - startY;
			if (Math.abs(nextTx - tx) > 3 || Math.abs(nextTy - ty) > 3) {
				didPan = true;
			}
			tx = nextTx;
			ty = nextTy;
			applyTransform();
		});

		window.addEventListener("mouseup", () => {
			if (!isPanning) return;
			isPanning = false;
			card.classList.remove("is-panning");
		});

		card.addEventListener(
			"click",
			(e) => {
				if (didPan) {
					e.stopPropagation();
					e.preventDefault();
					didPan = false;
				}
			},
			true,
		);

		card.addEventListener("dblclick", (e) => {
			if (scale > 1 && !(e.target as HTMLElement).closest("button, input, .stream-card-header")) {
				e.stopPropagation();
				scale = 1;
				applyTransform();
			}
		});
	}

	private setupGlobalShortcuts(): void {
		let allStreamsMuted = false;
		const DEFAULT_SHORTCUTS = {
			toggleMute: "CommandOrControl+Shift+M",
			toggleStream: "CommandOrControl+Shift+S",
			cycleSource: "CommandOrControl+Shift+C",
		};
		let currentShortcuts: Record<"toggleMute" | "toggleStream" | "cycleSource", string> = { ...DEFAULT_SHORTCUTS };

		const formatLabel = (acc: string): string => {
			if (!acc) return "Desativado";
			return acc.replace(/CommandOrControl/g, "Ctrl");
		};

		const renderButtons = () => {
			(["toggleMute", "toggleStream", "cycleSource"] as const).forEach((action) => {
				const btn = document.querySelector<HTMLButtonElement>(`.shortcut-recorder-btn[data-shortcut-action="${action}"]`);
				if (btn) {
					btn.textContent = formatLabel(currentShortcuts[action]);
					btn.classList.toggle("is-empty", !currentShortcuts[action]);
				}
			});
		};

		void window.api?.getGlobalShortcuts?.().then((cfg) => {
			if (cfg) {
				currentShortcuts = {
					toggleMute: cfg.toggleMute ?? DEFAULT_SHORTCUTS.toggleMute,
					toggleStream: cfg.toggleStream ?? DEFAULT_SHORTCUTS.toggleStream,
					cycleSource: cfg.cycleSource ?? DEFAULT_SHORTCUTS.cycleSource,
				};
				renderButtons();
			}
		});

		const saveShortcuts = async () => {
			const statusEl = document.getElementById("shortcuts-status-msg");
			const res = await window.api?.setGlobalShortcuts?.(currentShortcuts);
			if (statusEl) {
				if (res && !res.ok && res.failed?.length) {
					statusEl.textContent = `Não foi possível registrar: ${res.failed.join(", ")} (pode estar em uso por outro app).`;
					statusEl.style.color = "#f87171";
				} else {
					statusEl.textContent = "Atalhos globais salvos e ativos!";
					statusEl.style.color = "#34d399";
				}
			}
		};

		document.querySelectorAll<HTMLButtonElement>(".shortcut-recorder-btn").forEach((btn) => {
			const action = btn.dataset.shortcutAction as "toggleMute" | "toggleStream" | "cycleSource" | undefined;
			if (!action) return;

			btn.addEventListener("click", () => {
				btn.classList.add("is-recording");
				btn.textContent = "Pressione as teclas...";

				const onKeyDown = (e: KeyboardEvent) => {
					e.preventDefault();
					e.stopPropagation();
					if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
					if (e.key === "Escape") {
						window.removeEventListener("keydown", onKeyDown, true);
						btn.classList.remove("is-recording");
						renderButtons();
						return;
					}

					const parts: string[] = [];
					if (e.ctrlKey || e.metaKey) parts.push("CommandOrControl");
					if (e.altKey) parts.push("Alt");
					if (e.shiftKey) parts.push("Shift");

					let key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
					if (key === " ") key = "Space";
					parts.push(key);

					window.removeEventListener("keydown", onKeyDown, true);
					btn.classList.remove("is-recording");
					currentShortcuts[action] = parts.join("+");
					renderButtons();
					void saveShortcuts();
				};

				window.addEventListener("keydown", onKeyDown, true);
			});
		});

		document.querySelectorAll<HTMLButtonElement>(".shortcut-clear-btn").forEach((btn) => {
			const action = btn.dataset.shortcutClear as "toggleMute" | "toggleStream" | "cycleSource" | undefined;
			if (!action) return;
			btn.addEventListener("click", () => {
				currentShortcuts[action] = "";
				renderButtons();
				void saveShortcuts();
			});
		});

		document.getElementById("btn-reset-shortcuts")?.addEventListener("click", () => {
			currentShortcuts = { ...DEFAULT_SHORTCUTS };
			renderButtons();
			void saveShortcuts();
		});

		window.api?.onGlobalShortcutTriggered?.((action) => {
			if (action === "toggleMute") {
				allStreamsMuted = !allStreamsMuted;
				document.querySelectorAll<HTMLVideoElement>(".stream-card:not(#stream-card-local) video").forEach((v) => {
					v.muted = allStreamsMuted;
				});
				this.showSystemNoticeToast({
					id: `shortcut_mute_${Date.now()}`,
					type: "info",
					title: "Atalho Global",
					message: allStreamsMuted ? "Áudio das transmissões mutado." : "Áudio das transmissões restaurado.",
					date: new Date().toISOString(),
				});
			} else if (action === "toggleStream") {
				if (this.p2pManager?.getIsStreaming()) {
					this.stopStreaming();
				} else {
					this.startStreaming();
				}
			} else if (action === "cycleSource") {
				if (this.allSources.length > 0) {
					const nextIndex = (this.selectedSourceIndex + 1) % this.allSources.length;
					const source = this.allSources[nextIndex];
					this.leftSourcePicker?.setSelectedSource(source);
					this.onSourceSelected(source);
				}
			}
		});
	}

	private setupCustomRpcModal(): void {
		const modal = document.getElementById("modal-custom-rpc");
		const btnOpen = document.getElementById("btn-open-custom-rpc");
		const btnClose = document.getElementById("btn-close-custom-rpc");
		const btnCancel = document.getElementById("btn-cancel-custom-rpc");
		const btnSave = document.getElementById("btn-save-custom-rpc");
		const btnPreset = document.getElementById("btn-rpc-mode-preset");
		const btnCustom = document.getElementById("btn-rpc-mode-custom");
		const customFields = document.getElementById("rpc-custom-fields");
		const presetNotice = document.getElementById("rpc-preset-notice");
		const modeBadge = document.getElementById("rpc-current-mode-badge");

		const inputDetails = document.getElementById("rpc-input-details") as HTMLInputElement | null;
		const inputState = document.getElementById("rpc-input-state") as HTMLInputElement | null;
		const inputLargeText = document.getElementById("rpc-input-large-text") as HTMLInputElement | null;
		const chkTimer = document.getElementById("rpc-chk-timer") as HTMLInputElement | null;
		const inputBtn1Label = document.getElementById("rpc-input-btn1-label") as HTMLInputElement | null;
		const inputBtn1Url = document.getElementById("rpc-input-btn1-url") as HTMLInputElement | null;

		const prevDetails = document.getElementById("rpc-preview-details");
		const prevState = document.getElementById("rpc-preview-state");
		const prevTimer = document.getElementById("rpc-preview-timer");
		const prevBtn1 = document.getElementById("rpc-preview-btn1");

		let selectedMode: "preset" | "custom" = "preset";

		const updatePreview = () => {
			if (selectedMode === "preset") {
				if (prevDetails) prevDetails.textContent = "Shiro Screen Share";
				if (prevState) prevState.textContent = "No lobby • Preparando transmissão";
				if (prevTimer) prevTimer.classList.remove("hidden");
				if (prevBtn1) {
					prevBtn1.textContent = "Conheça a Shiro";
					prevBtn1.classList.remove("hidden");
				}
			} else {
				if (prevDetails) prevDetails.textContent = inputDetails?.value.trim() || "Shiro Screen Share";
				if (prevState) {
					const st = inputState?.value.trim();
					prevState.textContent = st || "";
					prevState.classList.toggle("hidden", !st);
				}
				if (prevTimer) prevTimer.classList.toggle("hidden", chkTimer ? !chkTimer.checked : false);
				if (prevBtn1) {
					const lbl = inputBtn1Label?.value.trim();
					const url = inputBtn1Url?.value.trim();
					if (lbl && url) {
						prevBtn1.textContent = lbl;
						prevBtn1.classList.remove("hidden");
					} else {
						prevBtn1.classList.add("hidden");
					}
				}
			}
		};

		const applyModeUi = (mode: "preset" | "custom") => {
			selectedMode = mode;
			btnPreset?.classList.toggle("active", mode === "preset");
			btnCustom?.classList.toggle("active", mode === "custom");
			customFields?.classList.toggle("hidden", mode === "preset");
			presetNotice?.classList.toggle("hidden", mode === "custom");
			if (modeBadge) {
				modeBadge.textContent = mode === "custom" ? "Personalizado" : "Pre-set da Shiro";
				modeBadge.classList.toggle("is-custom", mode === "custom");
			}
			updatePreview();
		};

		void window.api?.getDiscordRpcCustomConfig?.().then((cfg) => {
			if (!cfg) return;
			if (inputDetails) inputDetails.value = cfg.details || "";
			if (inputState) inputState.value = cfg.state || "";
			if (inputLargeText) inputLargeText.value = cfg.largeText || "";
			if (chkTimer) chkTimer.checked = cfg.showTimer !== false;
			if (inputBtn1Label) inputBtn1Label.value = cfg.button1Label || "";
			if (inputBtn1Url) inputBtn1Url.value = cfg.button1Url || "";
			applyModeUi(cfg.mode === "custom" ? "custom" : "preset");
		});

		const closeModal = () => modal?.classList.add("hidden");
		btnOpen?.addEventListener("click", () => {
			modal?.classList.remove("hidden");
			this.refreshIcons();
		});
		btnClose?.addEventListener("click", closeModal);
		btnCancel?.addEventListener("click", closeModal);
		modal?.addEventListener("click", (e) => {
			if (e.target === modal) closeModal();
		});

		btnPreset?.addEventListener("click", () => applyModeUi("preset"));
		btnCustom?.addEventListener("click", () => applyModeUi("custom"));

		[inputDetails, inputState, inputLargeText, inputBtn1Label, inputBtn1Url].forEach((el) => {
			el?.addEventListener("input", updatePreview);
		});
		chkTimer?.addEventListener("change", updatePreview);

		btnSave?.addEventListener("click", async () => {
			const btn1Url = inputBtn1Url?.value.trim() || "";
			const btn1Label = inputBtn1Label?.value.trim() || "";
			if (selectedMode === "custom" && btn1Label && btn1Url && !/^https?:\/\//i.test(btn1Url)) {
				void this.showAlert("A URL do Botão 1 deve começar com https:// ou http://");
				return;
			}
			const saved = await window.api?.setDiscordRpcCustomConfig?.({
				mode: selectedMode,
				details: inputDetails?.value.trim() || "",
				state: inputState?.value.trim() || "",
				largeText: inputLargeText?.value.trim() || "",
				showTimer: chkTimer ? chkTimer.checked : true,
				button1Label: btn1Label,
				button1Url: btn1Url,
			});
			if (saved) {
				applyModeUi(saved.mode);
			}
			closeModal();
		});
	}

	/**
	 * Renderiza os ícones lucide pendentes. O createIcons padrão recria TODOS os ícones
	 * do documento a cada chamada (os SVGs mantêm data-lucide), o que trocava elementos
	 * no meio de cliques e fazia botões "não responderem". Aqui só são processados os
	 * <i data-lucide> novos e os SVGs cujo data-lucide mudou (ex.: ícone da sala no header).
	 */
	private refreshIcons(): void {
		const PENDING = "data-lucide-pending";
		const RENDERED = "data-lucide-rendered";
		let pendingCount = 0;
		document.querySelectorAll<Element>("[data-lucide]").forEach((el) => {
			const name = el.getAttribute("data-lucide");
			if (!name) return;
			const isSvg = el.tagName.toLowerCase() === "svg";
			if (!isSvg || el.getAttribute(RENDERED) !== name) {
				el.setAttribute(PENDING, name);
				pendingCount++;
			}
		});
		if (pendingCount === 0) return;

		try {
			createIcons({
				nameAttr: PENDING,
				icons: {
					Sun, Moon, Monitor, Zap, Wifi, WifiOff, Target, RefreshCw,
					AppWindow, ScreenShare, Video, PlayCircle, Volume1, Volume2, Shield, ShieldAlert, ShieldCheck,
					VolumeX, MicOff, Radio, CheckCircle2, Play, Plus, Square, Loader2,
					Settings, X, Power, User, Users, Lock, Eye, EyeOff, LogOut, Search,
					ChevronLeft, ChevronRight, Check, Copy, Crown, MessageSquare, RotateCw, Sparkles, Globe,
					UserCog, BadgeCheck, Camera, Image, Trash2, Clock,
					UserCheck, UserPlus, Bell, BellOff, LogIn, KeyRound, Hash, CheckCheck,
					Megaphone, AlertTriangle, Send, Info, Cat, ExternalLink, CircleHelp, GraduationCap, ChevronDown, Pencil, Link,
					Maximize, Minimize, Gauge, Layers,
					CodeXml, FlaskConical, Hammer, House, Timer, Star, Reply, Download, Gamepad2, Keyboard, SlidersHorizontal, AtSign,
				},
			});
		} catch (err) {
			console.warn("[App] Icon creation warning:", err);
		}

		// Marca os SVGs gerados como renderizados (e limpa pendências de ícones desconhecidos)
		document.querySelectorAll<Element>(`[${PENDING}]`).forEach((el) => {
			const name = el.getAttribute(PENDING);
			el.removeAttribute(PENDING);
			if (el.tagName.toLowerCase() === "svg" && name) el.setAttribute(RENDERED, name);
		});
	}
}

const app = new ShiroApp();
(window as any).shiroApp = app;
app.initialize().catch((err) => console.error("[App] Init error:", err));