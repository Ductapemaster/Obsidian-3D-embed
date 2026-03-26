import { FileView, TFile, WorkspaceLeaf, Notice } from 'obsidian';

import ThreeJSPlugin from './main';
import { getRenderer, disposeRenderer } from './rendermanager';
import { initializeThreeJsScene } from './threejsScene';

export const MODEL_FILE_VIEW_TYPE = 'threed-model-file-view';

export const SUPPORTED_EXTENSIONS = ['stl', 'glb', 'gltf', 'obj', 'fbx', '3mf'];

export function getSidecarPath(file: TFile): string {
    return file.path + '.json';
}

export function buildDefaultConfig(plugin: ThreeJSPlugin, fileName: string): any {
    const lights = plugin.settings.lightSettings.map((l) => {
        const light: any = {
            type: l.dropdownValue,
            pos: l.position ?? [0, 0, 0],
            color: (l.color ?? '#FFFFFF').replace('#', ''),
            strength: l.intensity,
            show: false,
        };
        if (l.castShadows !== undefined) light.castShadows = l.castShadows;
        if (l.targetPosition !== undefined) light.target = l.targetPosition;
        if (l.distance !== undefined) light.distance = l.distance;
        if (l.angle !== undefined) light.angle = l.angle;
        if (l.dropdownValue === 'hemisphere') {
            light.skyColor = (l.color ?? 'FFFFFF').replace('#', '');
            light.groundColor = (l.secondaryColor ?? 'FFFFFF').replace('#', '');
        }
        return light;
    });

    return {
        models: [{
            name: fileName,
            scale: plugin.settings.standardScale,
            position: [plugin.settings.modelPosX, plugin.settings.modelPosY, plugin.settings.modelPosZ],
            rotation: [plugin.settings.modelRotX, plugin.settings.modelRotY, plugin.settings.modelRotZ],
        }],
        camera: {
            orthographic: plugin.settings.orthographicCam,
            camPosXYZ: [plugin.settings.camPosX, plugin.settings.camPosY, plugin.settings.camPosZ],
            LookatXYZ: [0, 0, 0],
        },
        scene: {
            backgroundColor: plugin.settings.colorChoice === 'transparent'
                ? 'transparent'
                : plugin.settings.standardColor,
            showGuiOverlay: plugin.settings.autoShowGUI,
            showAxisHelper: false,
            showGridHelper: false,
            showGroundShadows: plugin.settings.showGroundShadows,
            length: 10,
            gridSize: 10,
        },
        lights,
        stl: {
            stlColorHexString: plugin.settings.stlColor.replace('#', ''),
            stlWireframe: plugin.settings.stlWireframe,
        },
    };
}

export class ModelFileView extends FileView {
    plugin: ThreeJSPlugin;
    private blockId: string = '';
    private instanceId: string = '';

    constructor(leaf: WorkspaceLeaf, plugin: ThreeJSPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType(): string {
        return MODEL_FILE_VIEW_TYPE;
    }

    getDisplayText(): string {
        return this.file?.name ?? '3D Model';
    }

    async onLoadFile(file: TFile): Promise<void> {
        this.contentEl.empty();

        const contentContainer = this.contentEl.createDiv();
        contentContainer.style.width = '100%';
        contentContainer.style.height = '100%';

        // Read or create sidecar config
        let config: any;
        const sidecarPath = getSidecarPath(file);
        const sidecarAbstract = this.plugin.app.vault.getAbstractFileByPath(sidecarPath);

        if (sidecarAbstract instanceof TFile) {
            try {
                const raw = await this.plugin.app.vault.read(sidecarAbstract);
                config = JSON.parse(raw);
            } catch (e) {
                new Notice(`3D Embed: failed to parse sidecar config — using defaults.\n${e}`, 8000);
                config = buildDefaultConfig(this.plugin, file.name);
            }
        } else {
            config = buildDefaultConfig(this.plugin, file.name);
            try {
                await this.plugin.app.vault.create(sidecarPath, JSON.stringify(config, null, 2));
            } catch (_) {
                // Proceed even if creation fails (e.g. concurrent write)
            }
        }

        // Always overwrite models[0].name with the actual filename so a
        // stale sidecar doesn't point at the wrong model.
        if (Array.isArray(config.models) && config.models.length > 0) {
            config.models[0].name = file.name;
        }

        // Resolve the model URL directly — no metadataCache lookup needed.
        const resolvedUrl = this.plugin.app.vault.getResourcePath(file);
        const preResolvedModelPaths: Record<string, string> = { [file.name]: resolvedUrl };

        this.blockId = `file-view:${file.path}`;
        this.instanceId = `${this.blockId}:${Date.now()}:${Math.random()}`;

        const width = contentContainer.clientWidth || 400;
        const height = contentContainer.clientHeight || 400;

        const renderer = getRenderer(this.blockId, this.instanceId, contentContainer);

        // ctx is only used for the codeblock save-back path in gui2, which is
        // disabled when isFileView=true, so a minimal stub is sufficient.
        const ctxStub = { getSectionInfo: () => null, el: contentContainer };

        await initializeThreeJsScene(
            this.plugin,
            contentContainer,
            config,
            width,
            1,       // widthPercentage — fill the pane
            height,
            'center',
            ctxStub,
            renderer,
            false,   // grid
            false,   // scissor
            undefined,            // jic_gridSettings
            true,                 // isFileView
            preResolvedModelPaths,
        );
    }

    async onUnloadFile(file: TFile): Promise<void> {
        if (this.blockId && this.instanceId) {
            disposeRenderer(this.blockId, this.instanceId);
            this.blockId = '';
            this.instanceId = '';
        }
        this.contentEl.empty();
    }
}
