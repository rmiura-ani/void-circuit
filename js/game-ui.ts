/*
 * PROJECT: VOID-CIRCUIT
 *
 * UI・演出管理コンポーネント (game-ui.ts)
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */

import type { AudioManager } from './systems/audio.js';
import type { AssetManager } from './entities/base.js';
import type { WeaponMode } from './entities/player.js';

export interface GameUIDOM {
    startScreen: HTMLElement | null;
    livesDisplay: HTMLElement | null;
    weaponContainer: HTMLElement | null;
    weaponDisplay: HTMLElement | null;
    weaponHint: HTMLElement | null;
    scoreDisplay: HTMLElement | null;
    hiScoreDisplay: HTMLElement | null;
    gameContainer: HTMLElement | null;
    debugInfo: HTMLElement | null;
    fullscreenKv: HTMLElement | null;
    warpPlayer: HTMLImageElement | null;
}

export interface BossEntityLike {
    isBoss?: boolean;
    timeLimit?: number;
}

export interface ScenarioUIData {
    currentScenarioFrame?: number;
    currentIndex?: number;
    length?: number;
    stageName?: string;
    kv?: string | { path?: string; duration?: number } | null;
}

/** GameUIManager が参照する Game のインターフェース */
export interface GameUIContext {
    width: number;
    height: number;
    score: number;
    lives: number;
    frame: number;
    currentStageNum?: number;
    isPaused: boolean;
    isInvincibleCheat?: boolean;
    bossStartTime: number;
    entities?: BossEntityLike[];
    scenario?: ScenarioUIData;
    assets?: AssetManager & Record<string, HTMLImageElement | undefined>;
    readonly player?: {
        alive: boolean;
        weaponMode?: WeaponMode;
    };
    stats?: {
        enemiesSpawned: number;
        enemiesKilled: number;
    };
    sc?: {
        assetBase?: string;
        highScore?: number;
        audio?: AudioManager;
    };
    session?: {
        isCleared?: boolean;
        isEnding?: boolean;
    };
    endSession?: (reason?: string) => void;
}

const DEBUG_ELEMENT_IDS = [
    'debug-frame',
    'debug-scn-frame',
    'debug-index',
    'debug-bonus-time',
    'debug-load',
    'debug-spawn',
    'debug-kill',
] as const;

export class GameUIManager {
    public game: GameUIContext;
    public dom: GameUIDOM;

    // DOMキャッシュ比較用メモリ
    private _lastScoreText: string = '';
    private _lastHiScoreText: string = '';
    private _lastWeaponMode: WeaponMode | undefined;
    private _debugDomCache: Map<string, HTMLElement | null> = new Map();

    // 演出・タイマー管理用状態
    private _isCounterStopped: boolean = false;
    private _isExtending: boolean = false;
    private _blinkTimer: ReturnType<typeof setTimeout> | null = null;
    private _endingFadeTimer: ReturnType<typeof setTimeout> | null = null;

    public isKvActive: boolean = false;
    private _kvShown: boolean = false;

    private _endingPhase: number = 0;
    private _endingTimer: number = 0;

    constructor(game: GameUIContext) {
        this.game = game;

        this.dom = {
            startScreen: document.getElementById('start-screen'),
            livesDisplay: document.getElementById('lives-display'),
            weaponContainer: document.getElementById('weapon-container'),
            weaponDisplay: document.getElementById('weapon-display'),
            weaponHint: document.getElementById('weapon-hint'),
            scoreDisplay: document.getElementById('score-display'),
            hiScoreDisplay: document.getElementById('hi-score-display'),
            gameContainer: document.getElementById('game-container'),
            debugInfo: document.getElementById('debug-info'),
            fullscreenKv: document.getElementById('fullscreen-kv'),
            warpPlayer: document.getElementById('fullscreen-warp-player') as HTMLImageElement | null,
        };

        for (const id of DEBUG_ELEMENT_IDS) {
            this._debugDomCache.set(id, document.getElementById(id));
        }

        this.resetGameUIState();
    }

    public resetGameUIState(): void {
        this._isCounterStopped = false;
        this.resetStageUIState();
    }

    public resetStageUIState(): void {
        if (this._endingFadeTimer) {
            clearTimeout(this._endingFadeTimer);
            this._endingFadeTimer = null;
        }

        if (this.dom.startScreen) this.dom.startScreen.style.display = 'none';
        if (this.dom.livesDisplay) this.dom.livesDisplay.style.display = 'block';
        if (this.dom.weaponContainer) this.dom.weaponContainer.style.display = 'block';

        if (this.dom.scoreDisplay) this.dom.scoreDisplay.classList.remove('counter-stop');
        if (this.dom.hiScoreDisplay) this.dom.hiScoreDisplay.classList.remove('counter-stop');

        this.isKvActive = false;
        this._kvShown = false;

        this._endingPhase = 0;
        this._endingTimer = 0;

        if (this.dom.fullscreenKv) {
            this.dom.fullscreenKv.style.display = 'none';
            this.dom.fullscreenKv.style.opacity = '0';
        }
        if (this.dom.warpPlayer) {
            this.dom.warpPlayer.style.opacity = '1';
            this.dom.warpPlayer.classList.remove('trigger-warp');
        }

        this._lastScoreText = '';
        this._lastHiScoreText = '';
        this._lastWeaponMode = undefined;
    }

    public teardownStageUIState(): void {
        if (this._endingFadeTimer) {
            clearTimeout(this._endingFadeTimer);
            this._endingFadeTimer = null;
        }
        if (this.dom.weaponContainer) this.dom.weaponContainer.style.display = 'none';
        this.isKvActive = false;
        this._kvShown = false;
    }

    public update(): void {
        this._updateScoreUI();
        this._updateLivesUI();
        this._updateWeaponUI(this.game.player?.weaponMode);
        this._updateDebugInfo();
    }

    private _updateWeaponUI(weaponMode: WeaponMode | undefined): void {
        if (!weaponMode || weaponMode === this._lastWeaponMode) return;
        this._lastWeaponMode = weaponMode;

        const displayEl = this.dom.weaponDisplay;
        const hintEl = this.dom.weaponHint;

        if (displayEl) {
            displayEl.innerText = `WEAPON: ${weaponMode}`;
            displayEl.className = weaponMode === 'WIDE' ? 'mode-wide' : '';
        }
        if (hintEl) {
            hintEl.innerText = '[X]Key OR TAP SIDE-UI TO CHANGE';
        }
    }

    private _updateScoreUI(): void {
        const DIGITS = 7;
        const MAX_DISPLAY_SCORE = 9999990;

        if (this.dom.scoreDisplay) {
            const displayScore = Math.min(this.game.score || 0, MAX_DISPLAY_SCORE);
            const scoreText = `SCORE: ${displayScore.toString().padStart(DIGITS, '0')}`;

            if (this._lastScoreText !== scoreText) {
                this.dom.scoreDisplay.innerText = scoreText;
                this.dom.scoreDisplay.classList.toggle('counter-stop', this._isCounterStopped);
                this._lastScoreText = scoreText;

                if (!this._isCounterStopped) {
                    if (this.game.score >= MAX_DISPLAY_SCORE) {
                        this.game.sc?.audio?.playPowerUp?.();
                        this._isCounterStopped = true;
                    }
                }
            }
        }

        if (this.dom.hiScoreDisplay) {
            const currentHi = this.game.sc?.highScore || 0;
            const displayHiScore = Math.min(currentHi, MAX_DISPLAY_SCORE);
            const hiScoreText = `HI-SCORE: ${displayHiScore.toString().padStart(DIGITS, '0')}`;

            if (this._lastHiScoreText !== hiScoreText) {
                this.dom.hiScoreDisplay.innerText = hiScoreText;
                this.dom.hiScoreDisplay.classList.toggle('counter-stop', currentHi >= MAX_DISPLAY_SCORE);
                this._lastHiScoreText = hiScoreText;
            }
        }
    }

    public triggerExtendBlink(): void {
        this.game.sc?.audio?.playPowerUp?.();
        this._isExtending = true;
        this._updateLivesUI();

        if (this._blinkTimer) clearTimeout(this._blinkTimer);
        this._blinkTimer = setTimeout(() => {
            this._isExtending = false;
            this._updateLivesUI();
            this._blinkTimer = null;
        }, 2000);
    }

    // 残機表示
    private _updateLivesUI(): void {
        const el = this.dom.livesDisplay;
        if (!el) return;

        const count = Math.max(0, (this.game.lives || 0) - 1);
        const icon = '🚀';

        if (count === 0) {
            if (el.innerHTML !== '') el.innerHTML = '';
            return;
        }

        let html = '';

        if (count <= 3) {
            if (this._isExtending) {
                const baseIcons = icon.repeat(Math.max(0, count - 1));
                html = `${baseIcons}<span class="extend-blink-single">${icon}</span>`;
            } else {
                html = icon.repeat(count);
            }
        } else {
            if (this._isExtending) {
                html = `${icon}x<span class="extend-blink-single">${count}</span>`;
            } else {
                html = `${icon}x${count}`;
            }
        }

        if (el.innerHTML !== html) {
            el.innerHTML = html;
        }
    }

    private _getDebugEl(id: string): HTMLElement | null {
        if (!this._debugDomCache.has(id)) {
            this._debugDomCache.set(id, document.getElementById(id));
        }
        return this._debugDomCache.get(id) ?? null;
    }

    // デバック表示更新
    private _updateDebugInfo(): void {
        const debugEl = this.dom.debugInfo;
        if (!debugEl || !this.game.isInvincibleCheat) {
            if (debugEl) debugEl.style.display = 'none';
            return;
        }
        debugEl.style.display = 'block';

        const setElText = (id: string, val: string | number): void => {
            const el = this._getDebugEl(id);
            if (el) el.innerText = String(val);
        };

        setElText('debug-frame', this.game.frame);
        setElText('debug-scn-frame', this.game.scenario?.currentScenarioFrame || 0);
        setElText('debug-index', `${this.game.scenario?.currentIndex || 0} / ${this.game.scenario?.length || 0}`);

        const bonusEl = this._getDebugEl('debug-bonus-time');
        const boss = this.game.entities?.find((e) => e.isBoss);

        if (boss && this.game.bossStartTime > 0 && bonusEl) {
            const elapsed = this.game.frame - this.game.bossStartTime;
            const remaining = Math.max(0, (boss.timeLimit || 0) - elapsed);
            bonusEl.innerText = `${remaining}F (${(remaining / 60).toFixed(2)}s)`;
            bonusEl.style.color = remaining < 600 ? '#f00' : '#0ff';
        } else if (bonusEl) {
            bonusEl.innerText = '---';
            bonusEl.style.color = '#888';
        }
        setElText('debug-load', this.game.entities?.length || 0);
        setElText('debug-spawn', this.game.stats?.enemiesSpawned || 0);
        setElText('debug-kill', this.game.stats?.enemiesKilled || 0);
    }

    // オーバーレイ表示 game.ts の draw() から呼ばれる想定
    public drawOverlayMessages(ctx: CanvasRenderingContext2D): void {
        ctx.save();
        ctx.font = '16px "Press Start 2P", cursive';
        ctx.textAlign = 'center';

        // 優先度1: エンディング演出
        if (this.game.session?.isEnding) {
            this._drawEndingOverlay();
            ctx.restore();
            return;
        }

        // 優先度2: ゲームオーバー演出
        if (this.game.player && !this.game.player.alive && this.game.lives <= 0) {
            this._drawGameOverOverlay(ctx);
            ctx.restore();
            return;
        }

        // 優先度3: 道中KV演出
        this._drawStageKVOverlay(ctx);

        // 優先度4: ステージクリア演出
        if (this.game.session?.isCleared) {
            this._drawStageClearOverlay(ctx);
        }

        // 優先度5: ポーズ画面演出（最前面）
        if (this.game.isPaused) {
            this._drawPauseOverlay(ctx);
        }

        ctx.restore();
    }

    // ステージ開始 KV表示
    private _drawStageKVOverlay(ctx: CanvasRenderingContext2D): void {
        let kvPath: string | null = null;
        let kvDuration = 180;

        const scenario: ScenarioUIData = this.game.scenario || {};

        if (scenario.kv) {
            if (typeof scenario.kv === 'object') {
                kvPath = scenario.kv.path || null;
                kvDuration = scenario.kv.duration || 180;
            } else {
                kvPath = scenario.kv;
            }
        }

        if (kvPath && this.game.frame < kvDuration && !this._kvShown) {
            this.isKvActive = true;
            this._kvShown = true;
        }

        if (this.game.frame >= 0 && this.game.frame < kvDuration && this.isKvActive) {
            let textAlpha = 0;
            if (this.game.frame <= 30) {
                textAlpha = Math.min(1.0, Math.max(0, this.game.frame / 30));
            } else if (this.game.frame > (kvDuration - 30)) {
                textAlpha = Math.min(1.0, Math.max(0, (kvDuration - this.game.frame) / 30));
            } else {
                textAlpha = 1.0;
            }

            if (kvPath && this.game.assets) {
                const kvImage = this.game.assets.get?.(kvPath) || this.game.assets[kvPath];

                const rawSrc = kvImage?.src ? decodeURIComponent(kvImage.src) : '';
                const targetPath = decodeURIComponent(kvPath);

                const isCorrectImageLoaded = Boolean(
                    kvImage &&
                    kvImage.complete &&
                    kvImage.naturalWidth > 0 &&
                    rawSrc.endsWith(targetPath)
                );

                if (isCorrectImageLoaded && kvImage) {
                    ctx.save();
                    const progress = this.game.frame / kvDuration;

                    let kvAlpha = 0;
                    if (this.game.frame <= 25) {
                        kvAlpha = Math.min(1.0, Math.max(0, this.game.frame / 25));
                    } else if (this.game.frame > (kvDuration - 45)) {
                        kvAlpha = Math.min(1.0, Math.max(0, (kvDuration - this.game.frame) / 45));
                    } else {
                        kvAlpha = 1.0;
                    }

                    const baseWidth = this.game.width;
                    const aspectRatio = kvImage.height / kvImage.width;
                    const baseHeight = baseWidth * aspectRatio;
                    const scale = 1.12 - (progress * 0.12);
                    const drawWidth = baseWidth * scale;
                    const drawHeight = baseHeight * scale;
                    const drawX = (this.game.width - drawWidth) / 2;
                    const drawY = (this.game.height * 0.35) - (drawHeight / 2);

                    ctx.save();
                    ctx.globalCompositeOperation = 'source-over';
                    ctx.globalAlpha = kvAlpha * 0.6;
                    ctx.fillStyle = '#000000';
                    ctx.fillRect(0, 0, this.game.width, this.game.height);
                    ctx.restore();

                    ctx.globalCompositeOperation = 'screen';
                    ctx.globalAlpha = kvAlpha;
                    ctx.drawImage(kvImage, drawX, drawY, drawWidth, drawHeight);
                    ctx.restore();
                }
            }

            const textCenterY = this.game.height * 0.65;
            ctx.font = '16px "Press Start 2P", cursive';
            ctx.fillStyle = `rgba(0, 255, 255, ${textAlpha.toFixed(2)})`;
            ctx.fillText(`STAGE ${this.game.currentStageNum || 1}`, this.game.width / 2, textCenterY);

            ctx.font = '11px "Press Start 2P", cursive';
            ctx.fillStyle = `rgba(255, 255, 255, ${textAlpha.toFixed(2)})`;
            ctx.fillText(scenario.stageName || '', this.game.width / 2, textCenterY + 30);

        } else if (this.game.frame >= kvDuration && this.isKvActive) {
            this.isKvActive = false;
        }
    }

    // ステージクリア
    private _drawStageClearOverlay(ctx: CanvasRenderingContext2D): void {
        const stageNameStr = this.game.scenario?.stageName || '';
        ctx.fillStyle = '#0FF';
        ctx.fillText(`STAGE ${this.game.currentStageNum || 1} CLEAR`, this.game.width / 2, this.game.height / 2);
        ctx.font = '10px "Press Start 2P", cursive';
        ctx.fillStyle = '#FFF';
        ctx.fillText(stageNameStr, this.game.width / 2, this.game.height / 2 + 30);
    }

    // エンディング
    private _drawEndingOverlay(): void {
        const domKv = this.dom.fullscreenKv;
        const container = this.dom.gameContainer;
        const warpPlayer = this.dom.warpPlayer;

        if (this._endingPhase === 0) {
            this._endingPhase = 1;
            this._endingTimer = 0;

            if (container) container.style.display = 'none';

            if (domKv) {
                const assetBase = this.game.sc?.assetBase || '';
                const kvPath = `${assetBase}ending/kv.png`;
                domKv.style.backgroundImage = `url('${kvPath}')`;
                domKv.style.display = 'flex';
                if (this._endingFadeTimer) clearTimeout(this._endingFadeTimer);
                this._endingFadeTimer = setTimeout(() => {
                    domKv.style.opacity = '1';
                    this._endingFadeTimer = null;
                }, 50);
            }

            if (warpPlayer) {
                const assetBase = this.game.sc?.assetBase || '';
                const playerImgPath = `${assetBase}player.webp`;
                warpPlayer.src = playerImgPath;
                warpPlayer.classList.add('trigger-warp');
            }
        }

        this._endingTimer++;

        if (this._endingPhase === 1 && this._endingTimer >= 60) this._endingPhase = 2;
        if (this._endingPhase === 2 && this._endingTimer >= 330) this._endingPhase = 3;
        if (this._endingPhase === 3 && this._endingTimer >= 360) {
            this._endingPhase = 4;
            this._endingTimer = 0;
        }
        if (this._endingPhase === 4) {
            if (this._endingTimer === 60 && domKv) {
                domKv.style.opacity = '0';
            }

            if (this._endingTimer >= 180) {
                this._endingPhase = 5;
                if (this.game.session) {
                    this.game.session.isEnding = false;
                }
                this.resetGameUIState();
                if (container) container.style.display = 'block';
                console.log('[Ending] Full HTML-Ending completed. To Credits.');
                this.game.endSession?.('ALL STAGES CLEARED!');
            }
        }
    }

    // GAME OVER
    private _drawGameOverOverlay(ctx: CanvasRenderingContext2D): void {
        this.isKvActive = false;

        ctx.fillStyle = 'rgba(255, 0, 0, 0.5)';
        ctx.fillRect(0, this.game.height / 2 - 50, this.game.width, 100);
        ctx.fillStyle = '#FFF';
        ctx.fillText('GAME OVER', this.game.width / 2, this.game.height / 2);
    }

    // PAUSE
    private _drawPauseOverlay(ctx: CanvasRenderingContext2D): void {
        ctx.save();

        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.fillRect(0, 0, this.game.width, this.game.height);

        const centerX = this.game.width / 2;
        const centerY = this.game.height / 2;

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '12px "Press Start 2P", cursive';

        ctx.shadowColor = '#00ffff';
        ctx.shadowBlur = 10;

        ctx.fillStyle = '#ffffff';
        ctx.fillText('PAUSE', centerX, centerY - 15);

        ctx.shadowBlur = 0;
        ctx.font = '8px "Press Start 2P", cursive';

        if (Math.floor((this.game.frame || 0) / 30) % 2 === 0) {
            ctx.fillStyle = '#00ffff';
        } else {
            ctx.fillStyle = '#777777';
        }

        ctx.fillText('CLICK / TAP TO RESUME', centerX, centerY + 20);

        ctx.restore();
    }
}