/*
 * PROJECT: VOID-CIRCUIT
 *
 * game.ts - ゲーム全体を統括するメインクラス
 *
 * Copyright (c) 2026 あに。部長 / Ryo Miura
 * Licensed under the MIT License (see LICENSE file)
 * Note: Included assets are the property of their respective owners.
 */

import { ScenarioManager } from './systems/scenario.js';
import { AssetManager, Entity, type GameContext } from './entities/base.js';
import { GameUIManager } from './game-ui.js';
import { GameCollisionManager } from './game-collision.js';
import { BackgroundManager } from './background.js';
import { Random } from './systems/random.js';
import { ReplayManager } from './systems/replayManager.js';
import { GameInputSync } from './systems/inputSync.js';
import { GameSessionLifecycle } from './systems/sessionLifecycle.js';
import { GameEventController } from './game-events.js';
import { GAME_CONFIG, type GameControllerLike, type PlayerInputState } from './game-types.js';
import type { ControlInputType, GameInstanceLike } from './controller.js';
import type { GameStats, MissionConfig } from './ga.js';

import './entities/enemies/index.js';

import { Player, Bullet } from './entities/player.js';
import { Enemy, EnemyBullet } from './entities/enemy.js';
import { Particle } from './entities/effects.js';

export { GAME_CONFIG, type DifficultyParam, type PlayerInputState, type GameControllerLike } from './game-types.js';

/** ゲーム全体を統括するメインクラス */
export class Game implements GameContext, GameInstanceLike {
    public sc: GameControllerLike & GameContext['sc'];
    public canvas: HTMLCanvasElement;
    public ctx: CanvasRenderingContext2D;

    public background: BackgroundManager;
    public scenario: ScenarioManager;
    public assets: AssetManager;
    public ui: GameUIManager;
    public collisions: GameCollisionManager;
    public replay: ReplayManager;

    public readonly session: GameSessionLifecycle;
    private readonly _inputSync: GameInputSync;
    private readonly _events: GameEventController;

    private _score: number = 0;
    private _extendIndex: number = 0;
    private _hasExtended: boolean = false;

    public lives: number = 3;
    public isRunning: boolean = false;
    public isPaused: boolean = false;

    public seed: number = 0;
    public random!: Random;
    public stats!: GameStats;
    public missionConfig!: MissionConfig & { difficulty: string; lives: number };

    public currentStageNum: number = 1;
    public frame: number = 0;
    public entities: Entity[] = [];
    public player!: Player;

    constructor(controller: GameControllerLike) {
        if (!controller.canvas) {
            throw new Error('[Game] Canvas element (#game-canvas) is missing.');
        }
        const ctx = controller.canvas.getContext('2d');
        if (!ctx) {
            throw new Error('[Game] Failed to acquire 2D rendering context.');
        }

        this.canvas = controller.canvas;
        this.ctx = ctx;

        this.background = new BackgroundManager(GAME_CONFIG.WIDTH, GAME_CONFIG.HEIGHT);
        this.scenario = new ScenarioManager();
        this.assets = new AssetManager(controller.assetBase);
        this.sc = Object.assign(controller, { assets: this.assets }) as unknown as GameControllerLike & GameContext['sc'];

        this.ui = new GameUIManager(this as unknown as ConstructorParameters<typeof GameUIManager>[0]);
        this.collisions = new GameCollisionManager(this as unknown as ConstructorParameters<typeof GameCollisionManager>[0]);
        this.replay = new ReplayManager();

        this.session = new GameSessionLifecycle(this);
        this._inputSync = new GameInputSync(this);
        this._events = new GameEventController(this);

        this.reset();
    }

    // ==========================================
    // 1. Getter / Setter
    // ==========================================

    public get width(): number { return GAME_CONFIG.WIDTH; }
    public get height(): number { return GAME_CONFIG.HEIGHT; }
    public get uiHeaderHeight(): number { return GAME_CONFIG.UI_HEADER_HEIGHT; }
    public get playerSpawnYOffset(): number { return GAME_CONFIG.PLAYER_SPAWN_Y_OFFSET; }
    public get playerSpawnWaitTime(): number { return GAME_CONFIG.PLAYER_SPAWN_WAIT_TIME; }
    public get playerSpawnInvincibleTime(): number { return GAME_CONFIG.PLAYER_SPAWN_INVINCIBLE_TIME; }

    public get isInvincibleCheat(): boolean { return this.sc.config.isInvincibleCheat; }
    public get isBossActive(): boolean { return this.session.isBossActive; }
    public get currentInputState(): PlayerInputState { return this._inputSync.currentInputState; }

    public get score(): number { return this._score; }
    public set score(value: number) {
        const delta = value - this._score;
        this._score = value;
        if (delta > 0) this.checkExtend();
    }

    // ==========================================
    // 2. ライフサイクル
    // ==========================================

    public reset(seed: number = Date.now()): void {
        this.seed = seed;
        this.random = new Random(this.seed);

        this._score = 0;
        this._extendIndex = 0;
        this._hasExtended = false;

        this.lives = this.sc.config.lives;
        this.stats = {
            enemiesSpawned: 0,
            enemiesKilled: 0,
            shotsFired: 0,
            shotsHit: 0,
            inputMode: 'NONE'
        };
        this.missionConfig = {
            missionName: this.sc.tag,
            difficulty: this.sc.config.difficulty,
            extend: Array.isArray(this.sc.config.extend)
                ? this.sc.config.extend.join(',')
                : String(this.sc.config.extend ?? 'NONE'),
            lives: this.sc.config.lives,
            cheatUsed: this.sc.config.isInvincibleCheat
        };

        this.currentStageNum = 1;
        this.isPaused = false;
        this.frame = 0;

        this.session.resetSessionTimers();
        this._inputSync.reset();
        this._events.resetEscapeState();

        this.entities = [];
        this.player = new Player(this, this.sc.input as unknown as ConstructorParameters<typeof Player>[1], 0, 0);
        this.player.x = this.width / 2 - this.player.halfWidth;
        this.player.y = this.height - this.playerSpawnYOffset;

        this.scenario.reset();
        this.sc.audio.resetBGM();

        this.ctx.save();
        this.ctx.globalCompositeOperation = 'source-over';
        this.ctx.globalAlpha = 1;
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, this.width, this.height);
        this.ctx.restore();
    }

    public async start(initialInputMode: ControlInputType, startStage: number = 1, seed: number = Date.now()): Promise<void> {
        this.reset(seed);
        this.replay.startRecording(this.seed);
        this._events.attach();
        this.stats.inputMode = initialInputMode;

        const success = await this.session.initStage(startStage);
        if (!success) return;

        if (window.Analytics) {
            window.Analytics.logLevelStart(this.missionConfig);
        }
        this.isRunning = true;
    }

    public async startReplay(
        replayData: Parameters<ReplayManager['startPlayback']>[0],
        startStage: number = 1
    ): Promise<void> {
        this.reset(replayData.seed);
        this.replay.startPlayback(replayData);
        this._events.attach();

        const success = await this.session.initStage(startStage);
        if (!success) return;

        this.isRunning = true;
    }

    public initStage(stageNum: number): Promise<boolean> { return this.session.initStage(stageNum); }
    public goToNextStage(): Promise<void> { return this.session.goToNextStage(); }
    public endSession(msg: string = 'GAME OVER'): void { this.session.endSession(msg); }
    public detachEvents(): void { this._events.detach(); }

    public destroy(): void {
        this.isRunning = false;
        this._events.detach();
        this._events.resetEscapeState();
    }

    // ==========================================
    // 3. フレーム更新
    // ==========================================

    public update(): void {
        if (!this.isRunning) return;
        if (this.isPaused) {
            this.sc.input?.clearTriggers();
            return;
        }

        this._inputSync.tickCooldown();
        this.background.update(this.frame);

        if (!this._inputSync.processInputAndPlayer()) return;

        this.frame++;
        this.scenario.update(this as unknown as Parameters<ScenarioManager['update']>[0]);

        if (this.player?.alive) {
            this.collisions.check();
            this.session.checkClearCondition();
            this._inputSync.updateInputMode();
            if (this.frame % 5 === 0 && !this.isBossActive) {
                this.score += this.currentInputState.isFiring ? 20 : 30;
            }
        }

        this.session.updateRespawnOrGameOver();
        this.updateEntities();

        this.ui?.update();
    }

    public updateEntities(): void {
        const currentEntities = [...this.entities];
        currentEntities.forEach((e: Entity) => {
            e.update(this);
            if (e.active && typeof e.isOutOfBounds === 'function' && e.isOutOfBounds(this)) {
                e.active = false;
            }
        });
        this.entities = this.entities.filter((e: Entity) => e.active);
    }

    // ==========================================
    // 4. ルール & 描画
    // ==========================================

    public startBossBattle(): void {
        this.session.isBossActive = true;
        this.session.bossStartTime = this.frame;
    }

    public onPlayerMiss(): void {
        if (!this.player.alive) return;

        this.sc.audio.playExplosion();
        const px = this.player.x + this.player.halfWidth;
        const py = this.player.y + this.player.halfHeight;
        for (let i = 0; i < 30; i++) {
            this.entities.push(new Particle(px, py, 'player'));
        }

        if (this.isInvincibleCheat) {
            this.player.setInvincible(this.playerSpawnInvincibleTime);
            return;
        }

        this.player.alive = false;
        this.lives--;
        if (this.lives <= 0) {
            this.sc.audio.fadeOutBGM();
        }
    }

    public respawnPlayer(): void {
        this.player.x = this.width / 2 - this.player.halfWidth;
        this.player.y = this.height - this.playerSpawnYOffset;
        this.player.alive = true;
        this.player.setInvincible(this.playerSpawnInvincibleTime);
    }

    public checkExtend(): void {
        const threshold = this.sc.config.extend;
        if (threshold === 'NONE' || !threshold) return;

        if (typeof threshold === 'number') {
            if (!this._hasExtended && this.score >= threshold) {
                this.lives++;
                this._hasExtended = true;
                this.ui.triggerExtendBlink();
            }
            return;
        }

        if (this._extendIndex >= threshold.length) return;
        const nextThreshold = threshold[this._extendIndex];
        if (nextThreshold && this.score >= nextThreshold) {
            this.lives++;
            this._extendIndex++;
            this.ui.triggerExtendBlink();
        }
    }

    public draw(): void {
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, this.width, this.height);
        this.background.draw(this.ctx);

        if (!this.player) return;

        const bullets: Entity[] = [];
        const normalEnemies: Enemy[] = [];
        const bossEnemies: Enemy[] = [];
        const otherEntities: Entity[] = [];

        for (const e of this.entities) {
            if (e instanceof Bullet || e instanceof EnemyBullet) bullets.push(e);
            else if (e instanceof Enemy) (e.isBoss ? bossEnemies : normalEnemies).push(e);
            else otherEntities.push(e);
        }

        bullets.forEach(e => e.draw(this.ctx));
        normalEnemies.forEach(e => e.draw(this.ctx, this.isInvincibleCheat));
        bossEnemies.forEach(e => e.draw(this.ctx, this.isInvincibleCheat));
        otherEntities.forEach(e => e.draw(this.ctx));

        this.player.draw(this.ctx);
        this.ui.drawOverlayMessages(this.ctx);
    }
}