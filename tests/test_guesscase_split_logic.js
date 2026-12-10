const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

// Helper to colorize console output
const green = (text) => `\x1b[32m${text}\x1b[0m`;
const red = (text) => `\x1b[31m${text}\x1b[0m`;

// 1. Read and load the userscript
const scriptPath = path.join(__dirname, '..', 'src', 'MusicBrainz Guess Case Improver.user.js');
let code = fs.readFileSync(scriptPath, 'utf8');

// Insert exports hook at the end of the IIFE
const hookText = `
    globalThis.__TEST_EXPORTS__ = {
        applyAdvancedRules,
        cleanTrackModelAfterGuessFeat,
        cleanEntityModel,
        deduplicateACNamesList,
        mergeArtistCredits,
        extractTrailingEtis,
        propagateGidsFromTracksToRelease,
        removeRemixersFromACList,
        isArtistRemixerInTitle,
        enhanceReleaseGuessFeat,
        enhanceReactGuessCase,
        cleanTokenBoundaries,
        parseTitleStructure,
        resolveArtistPartIndex,
        findDuplicateACNodes,
        repairFeatBoundary,
        transformEntityTitleAndCredits,
        syncTrackCreditsToRelease,
        removeArtistFromTitle,
        setInputValue
    };
`;
code = code.replace(/\n\s*\}\)\(\);\s*$/, `\n${hookText}\n})();`);

// Create VM context
const MutationObserverMock = class {
    observe() { }
    disconnect() { }
};

const domMock = {
    body: {
        appendChild: () => { },
    },
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: () => { },
};

const windowListeners = { capture: {}, bubble: {} };
const windowMock = {
    location: { pathname: '/recording/create' },
    document: domMock,
    navigator: { userAgent: 'node' },
    addEventListener: (type, fn, useCapture) => {
        const phase = useCapture ? windowListeners.capture : windowListeners.bubble;
        (phase[type] = phase[type] || []).push(fn);
    },
};

const EventMock = class {
    constructor(type, options) {
        this.type = type;
        this.bubbles = !!options?.bubbles;
    }
};

const isVerbose = process.argv.includes('--verbose') || process.env.VERBOSE === '1';

let currentTestLogs = [];

const testConsole = {
    log: (...args) => {
        if (isVerbose) console.log(...args);
        else currentTestLogs.push(['log', args]);
    },
    info: (...args) => {
        if (isVerbose) console.info(...args);
        else currentTestLogs.push(['info', args]);
    },
    debug: (...args) => {
        if (isVerbose) console.debug(...args);
        else currentTestLogs.push(['debug', args]);
    },
    warn: (...args) => {
        console.warn(...args);
    },
    error: (...args) => {
        console.error(...args);
    }
};

const context = {
    window: windowMock,
    document: domMock,
    navigator: windowMock.navigator,
    MutationObserver: MutationObserverMock,
    Event: EventMock,
    GM: {
        info: {
            script: {
                name: 'MusicBrainz: Guess Case Improver'
            }
        }
    },
    console: testConsole,
    setTimeout: setTimeout,      // Fixed: Provide setTimeout context hooks
    clearTimeout: clearTimeout,  // Fixed: Provide clearTimeout context hooks
    globalThis: {}
};
context.globalThis = context;

vm.createContext(context);
vm.runInContext(code, context);

const lib = context.__TEST_EXPORTS__;

// Test harness helpers for observable-based assertions testing pure list transformations
lib.deduplicateACFromObservable = (acObservable, titleFeaturedCount = 0) => {
    if (typeof acObservable !== 'function') return;
    const ac = acObservable();
    if (!ac?.names?.length) return;
    const repairedNames = lib.deduplicateACNamesList(ac.names, titleFeaturedCount);
    acObservable({ ...ac, names: repairedNames });
};
lib.removeRemixersFromAC = (acObservable, title) => {
    if (typeof acObservable !== 'function' || !title) return;
    const ac = acObservable();
    if (!ac?.names?.length) return;
    const repaired = lib.removeRemixersFromACList(ac.names, title);
    if (repaired !== ac.names) {
        acObservable({ ...ac, names: repaired });
    }
};

// Helper to make mock Knockout observable
function makeObservable(initialValue) {
    let value = initialValue;
    const obs = function (newValue) {
        if (arguments.length > 0) {
            value = newValue;
        } else {
            return value;
        }
    };
    obs.peek = () => value;
    return obs;
}

// Global tests status
let failedTestsCount = 0;
let passedTestsCount = 0;

function runTestCase(name, setup, assertFn) {
    currentTestLogs = [];
    try {
        setup();
        assertFn();
        passedTestsCount++;
        if (isVerbose) {
            console.log(`${green('PASS')} - ${name}`);
        } else {
            process.stdout.write(green('.'));
        }
    } catch (e) {
        failedTestsCount++;
        if (!isVerbose) process.stdout.write('\n');
        console.log(`${red('FAIL')} - ${name}`);
        if (currentTestLogs.length > 0) {
            console.log('--- Captured Debug Logs for Failing Test ---');
            currentTestLogs.forEach(([type, args]) => {
                const formattedArgs = args.map(a => (typeof a === 'object' && a !== null) ? JSON.stringify(a) : a);
                console.error(`  [${type}]`, ...formattedArgs);
            });
        }
        console.error(e);
    }
}

function logSection(title) {
    if (isVerbose) {
        console.log(`\n${title}`);
    }
}

console.log('Running Guess Case / Guess Feat Improver regression tests...');
logSection('--- Scenario A: Knockout Observable is Available ---');

// Case 1
runTestCase('1. Title - Artist (Seeded match)', () => {
    this.track = {
        name: makeObservable('Autismus Anthem (musikvideo)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Klang der Nudel & Ultra Raphi', joinPhrase: ' feat. ', artist: { name: 'Klang der Nudel & Ultra Raphi' } },
                { name: 'Klang der Nudel', joinPhrase: ' & ', artist: null },
                { name: 'Kamimane', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Autismus Anthem - Klang der Nudel & Kamimane (musikvideo)',
        ['Klang der Nudel & Ultra Raphi']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'Autismus Anthem (musikvideo)');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Klang der Nudel');
    assert.strictEqual(ac.names[0].joinPhrase, ' & ');
    assert.strictEqual(ac.names[1].name, 'Kamimane');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 2
runTestCase('2. Artist - Title (Seeded match)', () => {
    this.track = {
        name: makeObservable('Autismus Anthem'),
        artistCredit: makeObservable({
            names: [
                { name: 'Klang der Nudel', joinPhrase: ' feat. ', artist: { name: 'Klang der Nudel' } },
                { name: 'Kamimane', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track, // Fixed: Re-aligned missing model argument mapping
        'Klang der Nudel feat. Kamimane - Autismus Anthem',
        ['Klang der Nudel']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'Autismus Anthem');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Klang der Nudel');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'Kamimane');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 3
runTestCase('3. Artist - Title (Aiobahn match)', () => {
    this.track = {
        name: makeObservable('letter (Official Visualizer)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Aiobahn', joinPhrase: ' feat. ', artist: { name: 'Aiobahn' } },
                { name: '9Lana', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Aiobahn feat. 9Lana - letter (Official Visualizer)',
        ['Aiobahn']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'letter (Official Visualizer)');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Aiobahn');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, '9Lana');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 4
runTestCase('4. Electric Callboy feat. The Offspring', () => {
    this.track = {
        name: makeObservable('LET THE GOOD TIMES ROLL (OFFICIAL VIDEO)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Electric Callboy', joinPhrase: ' feat. ', artist: { name: 'Electric Callboy' } },
                { name: 'The Offspring', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Electric Callboy feat. The Offspring - LET THE GOOD TIMES ROLL (OFFICIAL VIDEO)',
        ['Electric Callboy']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'LET THE GOOD TIMES ROLL (OFFICIAL VIDEO)');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Electric Callboy');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'The Offspring');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 5
runTestCase('5. Title / Artist (wotaku match)', () => {
    this.track = {
        name: makeObservable('snooze'),
        artistCredit: makeObservable({
            names: [
                { name: 'wotaku', joinPhrase: ' feat. ', artist: { name: 'wotaku' } },
                { name: 'SHIKI', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'snooze / wotaku feat. SHIKI',
        ['wotaku']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'snooze');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'wotaku');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'SHIKI');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 6
runTestCase('6. Brutalismus 3000 (with Boys Noize)', () => {
    this.track = {
        name: makeObservable('I Bring My Gun To The Function (Official Video)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Brutalismus 3000', joinPhrase: ' with ', artist: { name: 'Brutalismus 3000' } },
                { name: 'Boys Noize', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Brutalismus 3000 - I Bring My Gun To The Function (with Boys Noize) (Official Video)',
        ['Brutalismus 3000']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'I Bring My Gun To The Function (Official Video)');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Brutalismus 3000');
    assert.strictEqual(ac.names[0].joinPhrase, ' with ');
    assert.strictEqual(ac.names[1].name, 'Boys Noize');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 7
runTestCase('7. DryftiN - Playing with FIRE!!! (feat. Yi Xi)', () => {
    this.track = {
        name: makeObservable('Playing with FIRE!!!'),
        artistCredit: makeObservable({
            names: [
                { name: 'DryftiN', joinPhrase: ' feat. ', artist: { name: 'DryftiN' } },
                { name: 'Yi Xi', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'DryftiN - Playing with FIRE!!! (feat. Yi Xi)',
        ['DryftiN']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'Playing with FIRE!!!');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'DryftiN');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'Yi Xi');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 8
runTestCase('8. Chenomio (no space feat. 重音テト)', () => {
    this.track = {
        name: makeObservable('フィクションです。'),
        artistCredit: makeObservable({
            names: [
                { name: 'Chenomio', joinPhrase: ' feat. ', artist: { name: 'Chenomio' } },
                { name: '重音テト', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Chenomio -フィクションです。feat.重音テト',
        ['Chenomio']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'フィクションです。');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Chenomio');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, '重音テト');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 9 — [NOT PURSUED] Ambiguous reversed layout where neither part is in pristine artist context.
// When neither part matches pristine context (e.g. release artist "Taiko no Tatsujin"),
// promoting an unknown part ("PinocchioP") to artist conflicts with subtitle/translation patterns
// (e.g. Bug 8: "BUNKA開放区 - Culture open area"). This case is deemed too ambiguous to safely infer.
/*
runTestCase('9. [NOT PURSUED] Smart Merge / Safe Fallback (Taiko no Tatsujin)', () => {
    this.track = {
        name: makeObservable('シャニムニ花火 - ピノキオピー'),
        artistCredit: makeObservable({
            names: [
                { name: '太鼓の達人 公式チャンネル (Taiko no Tatsujin)', joinPhrase: ' feat. ', artist: { name: 'Taiko' } },
                { name: '初音ミク', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'シャニムニ花火 - ピノキオピー feat. 初音ミク',
        ['太鼓の達人 公式チャンネル (Taiko no Tatsujin)']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'シャニムニ花火');
    assert.strictEqual(ac.names.length, 3);
    assert.strictEqual(ac.names[0].name, '太鼓の達人 公式チャンネル (Taiko no Tatsujin)');
    assert.strictEqual(ac.names[0].joinPhrase, ' & ');
    assert.strictEqual(ac.names[1].name, 'ピノキオピー');
    assert.strictEqual(ac.names[1].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[2].name, '初音ミク');
    assert.strictEqual(ac.names[2].joinPhrase, '');
});
*/

// Case 10
runTestCase('10. Reversed Layout (PinocchioP match)', () => {
    this.track = {
        name: makeObservable('シャニムニ花火'),
        artistCredit: makeObservable({
            names: [
                { name: 'ピノキオピー', joinPhrase: ' feat. ', artist: { name: 'PinocchioP' } },
                { name: '初音ミク', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'シャニムニ花火 - ピノキオピー feat. 初音ミク',
        ['ピノキオピー']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'シャニムニ花火');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'ピノキオピー');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, '初音ミク');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 11
runTestCase('11. Multiple primary artists matching seeded single artist', () => {
    this.track = {
        name: makeObservable('ヴィオレッタ (Official Video)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Giga', joinPhrase: ' & ', artist: null },
                { name: 'TeddyLoid', joinPhrase: ' feat. ', artist: { name: 'TeddyLoid' } },
                { name: '超学生', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Giga & TeddyLoid - ヴィオレッタ feat. 超学生 (Official Video)',
        ['TeddyLoid']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'ヴィオレッタ (Official Video)');
    assert.strictEqual(ac.names.length, 3);
    assert.strictEqual(ac.names[0].name, 'Giga');
    assert.strictEqual(ac.names[0].joinPhrase, ' & ');
    assert.strictEqual(ac.names[1].name, 'TeddyLoid');
    assert.strictEqual(ac.names[1].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[2].name, '超学生');
    assert.strictEqual(ac.names[2].joinPhrase, '');
});

// Case 12
runTestCase('12. Space mismatch bypass (HONK THE HORN)', () => {
    this.track = {
        name: makeObservable('WILD SIDE 【Official Music Video】'),
        artistCredit: makeObservable({
            names: [
                { name: 'HONK THE HORN', joinPhrase: '', artist: { name: 'HONKTHEHORN' } }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'WILD SIDE - HONK THE HORN 【Official Music Video】',
        ['HONKTHEHORN']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'WILD SIDE 【Official Music Video】');
    assert.strictEqual(ac.names.length, 1);
    assert.strictEqual(ac.names[0].name, 'HONK THE HORN');
    assert.strictEqual(ac.names[0].joinPhrase, '');
});

// Case 13
runTestCase('13. Pre-existing primary guest artist credit reordering (User Issue)', () => {
    this.track = {
        name: makeObservable('Dub 003'),
        artistCredit: makeObservable({
            names: [
                { name: 'Cosmonection', joinPhrase: ', ', artist: { gid: 'fcefeeef-674f-4c2e-b45a-d3932528f543' } },
                { name: 'Tour‐Maubourg', joinPhrase: ' & ', artist: { gid: '72b1a51c-a23e-4202-b8eb-fffd46f578fa' } },
                { name: 'Marc Bianco', joinPhrase: ' feat. ', artist: { gid: '46c0116f-10e8-4ab4-b4c7-8f0e6b246afb' } },
                { name: 'Cosmonection', joinPhrase: ' & ', artist: null },
                { name: 'Marc Bianco', joinPhrase: ' & ', artist: null },
                { name: 'Cosmonection', joinPhrase: ' & ', artist: null },
                { name: 'Marc Bianco', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.deduplicateACFromObservable(this.track.artistCredit);
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(ac.names.length, 3);

    assert.strictEqual(ac.names[0].name, 'Tour‐Maubourg');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[0].artist?.gid, '72b1a51c-a23e-4202-b8eb-fffd46f578fa');

    assert.strictEqual(ac.names[1].name, 'Cosmonection');
    assert.strictEqual(ac.names[1].joinPhrase, ' & ');
    assert.strictEqual(ac.names[1].artist?.gid, 'fcefeeef-674f-4c2e-b45a-d3932528f543');

    assert.strictEqual(ac.names[2].name, 'Marc Bianco');
    assert.strictEqual(ac.names[2].joinPhrase, '');
    assert.strictEqual(ac.names[2].artist?.gid, '46c0116f-10e8-4ab4-b4c7-8f0e6b246afb');
});

// Case 14
runTestCase('14. Recursive ETI extraction in applyAdvancedRules', () => {
    const result = lib.applyAdvancedRules('Dub 003 (Official Video) (Official Lyric Video)');
    assert.strictEqual(result, 'Dub 003 (official video) (official lyric video)');
}, () => { });

// Case 15
runTestCase('15. Preserving GID in deduplicateACFromObservable when duplicate holds the GID', () => {
    this.track = {
        name: makeObservable('id 2022'),
        artistCredit: makeObservable({
            names: [
                { name: 'W/N', joinPhrase: ' feat. ', artist: { gid: '00a1a122-c3e3-4d65-b28e-ca330fdd82b2' } },
                { name: '267', joinPhrase: ' feat. ', artist: null },
                { name: '267', joinPhrase: '', artist: { gid: 'b8ccd64f-e2d5-4097-b5cc-8fa3d468f17f' } }
            ]
        })
    };
    lib.deduplicateACFromObservable(this.track.artistCredit);
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'W/N');
    assert.strictEqual(ac.names[0].artist?.gid, '00a1a122-c3e3-4d65-b28e-ca330fdd82b2');
    assert.strictEqual(ac.names[1].name, '267');
    assert.strictEqual(ac.names[1].artist?.gid, 'b8ccd64f-e2d5-4097-b5cc-8fa3d468f17f');
});

// Case 16
runTestCase('16. Propagating GIDs from track artist credits to release artist credits', () => {
    this.release = {
        artistCredit: makeObservable({
            names: [
                { name: 'W/N', joinPhrase: ' feat. ', artist: { gid: '00a1a122-c3e3-4d65-b28e-ca330fdd82b2' } },
                { name: '267', joinPhrase: '', artist: null }
            ]
        }),
        mediums: makeObservable([
            {
                tracks: makeObservable([
                    {
                        artistCredit: makeObservable({
                            names: [
                                { name: 'W/N', joinPhrase: ' feat. ', artist: { gid: '00a1a122-c3e3-4d65-b28e-ca330fdd82b2' } },
                                { name: '267', joinPhrase: '', artist: { gid: 'b8ccd64f-e2d5-4097-b5cc-8fa3d468f17f' } }
                            ]
                        })
                    }
                ])
            }
        ])
    };
    lib.propagateGidsFromTracksToRelease(this.release);
}, () => {
    const ac = this.release.artistCredit();
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'W/N');
    assert.strictEqual(ac.names[0].artist?.gid, '00a1a122-c3e3-4d65-b28e-ca330fdd82b2');
    assert.strictEqual(ac.names[1].name, '267');
    assert.strictEqual(ac.names[1].artist?.gid, 'b8ccd64f-e2d5-4097-b5cc-8fa3d468f17f');
});

// Case 17
runTestCase('17. Processing an entire multi-track remix release tracklist and asserting titles', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_remove_remixers=true';

    const rawTracklist = [
        {
            originalTitle: 'Kinda Funny - AR/CO Remix',
            names: [
                { name: 'Young Bombs', joinPhrase: ', ', artist: { gid: '5514b719-290b-46f8-a48b-9e9879a1e09b' } },
                { name: 'Audrey Mika', joinPhrase: ' & ', artist: { gid: '00998e69-c399-458e-bc6b-0d7924ac6837' } },
                { name: 'AR/CO', joinPhrase: '', artist: { gid: '1a56c465-f75c-46dc-8c5c-9486de1f53cd' } }
            ]
        },
        {
            originalTitle: 'Kinda Funny - Corvad Remix',
            names: [
                { name: 'Young Bombs', joinPhrase: ', ', artist: { gid: '5514b719-290b-46f8-a48b-9e9879a1e09b' } },
                { name: 'Audrey Mika', joinPhrase: ' & ', artist: { gid: '00998e69-c399-458e-bc6b-0d7924ac6837' } },
                { name: 'Corvad', joinPhrase: '', artist: { gid: '3af04cc2-787b-4a00-addd-5c266691d037' } }
            ]
        },
        {
            originalTitle: 'Kinda Funny - CharlieWonder & TOBER Remix',
            names: [
                { name: 'Young Bombs', joinPhrase: ', ', artist: { gid: '5514b719-290b-46f8-a48b-9e9879a1e09b' } },
                { name: 'Audrey Mika', joinPhrase: ', ', artist: { gid: '00998e69-c399-458e-bc6b-0d7924ac6837' } },
                { name: 'CharlieWonder', joinPhrase: ' & ', artist: { gid: '3ec07a30-5732-4d3f-bec5-cda1bc8d96b7' } },
                { name: 'TOBER', joinPhrase: '', artist: { gid: '0ccc578f-3342-40de-8b6c-1d0ea5930dd4' } }
            ]
        }
    ];

    this.processedTracks = rawTracklist.map((t, idx) => {
        const postNativeTitle = (idx === 2) ? 'Kinda Funny' : t.originalTitle;
        const postNativeNames = (idx === 2)
            ? [
                { name: 'Young Bombs', joinPhrase: ', ', artist: { gid: '5514b719-290b-46f8-a48b-9e9879a1e09b' } },
                { name: 'Audrey Mika', joinPhrase: ', ', artist: { gid: '00998e69-c399-458e-bc6b-0d7924ac6837' } },
                { name: 'CharlieWonder', joinPhrase: ' & ', artist: { gid: '3ec07a30-5732-4d3f-bec5-cda1bc8d96b7' } },
                { name: 'TOBER Remix', joinPhrase: '', artist: null }
            ]
            : t.names;
        return {
            name: makeObservable(postNativeTitle),
            artistCredit: makeObservable({ names: postNativeNames })
        };
    });

    this.processedTracks.forEach((trackModel, idx) => {
        lib.cleanTrackModelAfterGuessFeat(
            trackModel,
            rawTracklist[idx].originalTitle,
            ['Young Bombs', 'Audrey Mika'],
            rawTracklist[idx].names
        );
    });

    context.document.cookie = originalCookie;
}, () => {
    const expectedTitles = [
        'Kinda Funny - AR/CO Remix',
        'Kinda Funny - Corvad Remix',
        'Kinda Funny - CharlieWonder & TOBER Remix'
    ];

    this.processedTracks.forEach((track, idx) => {
        const ac = track.artistCredit();
        const tNum = idx + 1;

        assert.strictEqual(ac.names.length, 2, `Track ${tNum}: Should strip remixers down to exactly 2 artists.`);
        assert.strictEqual(ac.names[0].name, 'Young Bombs');
        assert.strictEqual(ac.names[0].joinPhrase, ' & ');
        assert.strictEqual(ac.names[1].name, 'Audrey Mika');
        assert.strictEqual(ac.names[1].joinPhrase, '', `Track ${tNum}: Final surviving artist join phrase must be empty.`);

        assert.strictEqual(
            track.name(),
            expectedTitles[idx],
            `Track ${tNum}: Title should preserve the remix suffix context unchanged during the artist text separation loop.`
        );
    });
});

// Case 18
runTestCase('18. CamelCase word preservation in applyAdvancedRules', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_keepuppercase=true';

    const inputTitle = 'Kinda Funny (CharlieWonder & TOBER Remix)';
    const postNativeTitle = 'Kinda Funny (Charliewonder & TOBER Remix)';

    this.res = lib.applyAdvancedRules(postNativeTitle, null, inputTitle);

    context.document.cookie = originalCookie;
}, () => {
    assert.strictEqual(this.res, 'Kinda Funny (CharlieWonder & TOBER Remix)');
});

// Case 19
runTestCase('19. Overwriting spelling and casing with parsed title casing during deduplication (sandbag Case)', () => {
    this.track = {
        name: makeObservable('sandbag'),
        artistCredit: makeObservable({
            names: [
                { name: 'Dada', joinPhrase: ', ', artist: { gid: '1273ffd9-cf4a-4b57-90b0-4ba902322213' } },
                { name: 'Kasane Teto', joinPhrase: ' & ', artist: { gid: '98f7cec1-3be2-4ccf-97a9-3dbb001700b4' } },
                { name: 'Una Otomachi', joinPhrase: '', artist: { gid: '2517c541-8c87-473a-945b-cd9e2466ecee' } },
                { name: 'KASANE TETO', joinPhrase: ' & ', artist: null },
                { name: 'Una Otomachi', joinPhrase: '', artist: null }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'sandbag (feat. KASANE TETO & Una Otomachi)',
        ['Dada']
    );
}, () => {
    const ac = this.track.artistCredit();
    assert.strictEqual(this.track.name(), 'sandbag');
    assert.strictEqual(ac.names.length, 3);
    assert.strictEqual(ac.names[0].name, 'Dada');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'KASANE TETO');
    assert.strictEqual(ac.names[1].joinPhrase, ' & ');
    assert.strictEqual(ac.names[2].name, 'Una Otomachi');
    assert.strictEqual(ac.names[2].joinPhrase, '');
});

// Case 20
runTestCase('20. Integration Smoke Test: enhanceReleaseGuessFeat executes without ReferenceErrors', () => {
    const originalSetTimeout = context.setTimeout;

    let setTimeoutCallback = null;
    context.setTimeout = (cb, ms) => {
        setTimeoutCallback = cb;
    };

    context.window.MB = {
        getSourceEntityInstance: () => ({
            artistCredit: makeObservable({
                names: [{ name: 'Klang der Nudel & Ultra Raphi', joinPhrase: '', artist: null }]
            }),
            name: makeObservable('Autismus Anthem - Klang der Nudel & Kamimane (musikvideo)')
        })
    };

    const mockInput = {
        value: 'Autismus Anthem - Klang der Nudel & Kamimane (musikvideo)',
        name: 'edit-recording.name',
        dispatchEvent: () => { }
    };

    const mockButton = {
        dataset: {},
        closest: (selector) => {
            if (selector === 'tr.track') return null;
            return {
                querySelector: () => mockInput
            };
        },
        addEventListener: function (event, callback) {
            this.clickCallback = callback;
        }
    };

    lib.enhanceReleaseGuessFeat(mockButton);
    assert.strictEqual(typeof mockButton.clickCallback, 'function');

    mockButton.clickCallback({
        stopImmediatePropagation: () => { }
    });

    assert.strictEqual(typeof setTimeoutCallback, 'function');
    setTimeoutCallback();

    context.setTimeout = originalSetTimeout;
    delete context.window.MB;
}, () => {
    // Passed if no exceptions thrown
});

// Case 21
runTestCase('21. Seeded unlinked URL artists with blank entity placeholders (Mayanari Case)', () => {
    this.recordingModel = {
        name: makeObservable('Mayanari - I Should Kill Myself'),
        artistCredit: makeObservable({
            names: [
                {
                    name: 'Mayanari',
                    joinPhrase: '',
                    artist: {
                        id: '',
                        gid: '',
                        name: '',
                        sort_name: '',
                        entityType: 'artist'
                    }
                }
            ]
        })
    };

    lib.cleanEntityModel({
        model: this.recordingModel,
        originalTitle: 'Mayanari - I Should Kill Myself',
        originalArtists: ['Mayanari']
    });
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 1, 'Should keep the single primary artist credit entry.');
    assert.strictEqual(ac.names[0].name, 'Mayanari', 'Should preserve the exact unlinked text name.');
    assert.strictEqual(this.recordingModel.name(), 'I Should Kill Myself', 'Should isolate track title text completely.');
});

// Case 22
runTestCase('22. Sort-name based matching from parsed artists in title', () => {
    this.recordingModel = {
        name: makeObservable('Abenteuerland'),
        artistCredit: makeObservable({
            names: [
                {
                    name: 'Die Ärzte',
                    joinPhrase: '',
                    artist: {
                        id: 45678,
                        gid: '20630420-6d43-4e4d-b6a6-0d69d79bc758',
                        name: 'Die Ärzte',
                        sort_name: 'Ärzte, Die',
                        entityType: 'artist'
                    }
                }
            ]
        })
    };

    lib.cleanEntityModel({
        model: this.recordingModel,
        originalTitle: 'Ärzte, Die - Abenteuerland',
        originalArtists: ['Ärzte, Die']
    });
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 1);
    assert.strictEqual(ac.names[0].name, 'Die Ärzte', 'Should map sort_name in title back to credited name.');
    assert.strictEqual(this.recordingModel.name(), 'Abenteuerland', 'Should match sort_name and strip it from the title.');
});

// Case 23
runTestCase('23. Deduplicate romanized/foreign name credits via sort_name in deduplicateACFromObservable', () => {
    this.recordingModel = {
        name: makeObservable('In The Field Like (Feat. Solaria & Hatsune Miku)'),
        artistCredit: makeObservable({
            names: [
                {
                    name: 'Cereal Experiments',
                    joinPhrase: ' feat. ',
                    artist: {
                        id: 3037978,
                        gid: '059483fe-9f3c-4130-a7ad-28b60c526182',
                        name: 'Cereal Experiments',
                        sort_name: 'Cereal Experiments',
                        entityType: 'artist'
                    }
                },
                {
                    name: '初音ミク',
                    joinPhrase: ' & ',
                    artist: {
                        id: 491324,
                        gid: '130d679a-9a92-4373-8348-0800b6b93a30',
                        name: '初音ミク',
                        sort_name: 'Hatsune, Miku',
                        entityType: 'artist'
                    }
                },
                {
                    name: 'SOLARIA',
                    joinPhrase: ' feat. ',
                    artist: {
                        id: 2277141,
                        gid: '259a4a61-f9e7-444a-a4d3-608eb71f0e29',
                        name: 'SOLARIA',
                        sort_name: 'SOLARIA',
                        entityType: 'artist'
                    }
                },
                {
                    name: 'Solaria',
                    joinPhrase: ' & ',
                    artist: null
                },
                {
                    name: 'Hatsune Miku',
                    joinPhrase: '',
                    artist: null
                }
            ]
        })
    };

    lib.deduplicateACFromObservable(this.recordingModel.artistCredit, 2);
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 3);
    assert.strictEqual(ac.names[0].name, 'Cereal Experiments');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'Solaria');
    assert.strictEqual(ac.names[1].joinPhrase, ' & ');
    assert.strictEqual(ac.names[1].artist.gid, '259a4a61-f9e7-444a-a4d3-608eb71f0e29');
    assert.strictEqual(ac.names[2].name, 'Hatsune Miku');
    assert.strictEqual(ac.names[2].joinPhrase, '');
    assert.strictEqual(ac.names[2].artist.gid, '130d679a-9a92-4373-8348-0800b6b93a30');
});

// Case 24
runTestCase('24. Deduplicate partial-match features and format correctly when not all match', () => {
    this.recordingModel = {
        name: makeObservable('TALK (Feat. Solaria & Stardust)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Cereal Experiments', joinPhrase: ' feat. ', artist: { gid: '059483fe-9f3c-4130-a7ad-28b60c526182' } },
                { name: 'SOLARIA', joinPhrase: ' & ', artist: { gid: '259a4a61-f9e7-444a-a4d3-608eb71f0e29' } },
                { name: '星尘Infinity', joinPhrase: ' feat. ', artist: { gid: 'a3e8a29e-83e8-436f-9a64-37d28b5c5aff' } },
                { name: 'Solaria', joinPhrase: ' & ', artist: null },
                { name: 'Stardust', joinPhrase: '', artist: null }
            ]
        })
    };

    lib.deduplicateACFromObservable(this.recordingModel.artistCredit, 2);
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 4);
    assert.strictEqual(ac.names[0].name, 'Cereal Experiments');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, '星尘Infinity');
    assert.strictEqual(ac.names[1].joinPhrase, ', ');
    assert.strictEqual(ac.names[2].name, 'Solaria');
    assert.strictEqual(ac.names[2].joinPhrase, ' & ');
    assert.strictEqual(ac.names[3].name, 'Stardust');
    assert.strictEqual(ac.names[3].joinPhrase, '');
});

// Case 25
runTestCase('25. Normalize multiple ampersands to standard commas and ampersand list', () => {
    this.recordingModel = {
        name: makeObservable('sandbag'),
        artistCredit: makeObservable({
            names: [
                { name: 'Cereal Experiments', joinPhrase: ' feat. ', artist: null },
                { name: '星尘Infinity', joinPhrase: ' & ', artist: null },
                { name: 'Stardust', joinPhrase: ' & ', artist: null },
                { name: 'Hatsune Miku', joinPhrase: '', artist: null }
            ]
        })
    };

    lib.deduplicateACFromObservable(this.recordingModel.artistCredit, 0);
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 4);
    assert.strictEqual(ac.names[0].name, 'Cereal Experiments');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, '星尘Infinity');
    assert.strictEqual(ac.names[1].joinPhrase, ', ');
    assert.strictEqual(ac.names[2].name, 'Stardust');
    assert.strictEqual(ac.names[2].joinPhrase, ' & ');
    assert.strictEqual(ac.names[3].name, 'Hatsune Miku');
    assert.strictEqual(ac.names[3].joinPhrase, '');
});

// Case 26
runTestCase('26. Format primary artist join phrases standardly if they all match default styles (Atreyu Case)', () => {
    this.recordingModel = {
        name: makeObservable('Children of Light'),
        artistCredit: makeObservable({
            names: [
                { name: 'Atreyu', joinPhrase: ', ', artist: null },
                { name: 'Soulfly', joinPhrase: ' feat. ', artist: null },
                { name: 'Max Cavalera', joinPhrase: '', artist: null }
            ]
        })
    };

    lib.deduplicateACFromObservable(this.recordingModel.artistCredit, 0);
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 3);
    assert.strictEqual(ac.names[0].name, 'Atreyu');
    assert.strictEqual(ac.names[0].joinPhrase, ' & ');
    assert.strictEqual(ac.names[1].name, 'Soulfly');
    assert.strictEqual(ac.names[1].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[2].name, 'Max Cavalera');
    assert.strictEqual(ac.names[2].joinPhrase, '');
});

// Case 27
runTestCase('27. Preserve non-standard primary join phrases (e.g. vs.)', () => {
    this.recordingModel = {
        name: makeObservable('Children of Light'),
        artistCredit: makeObservable({
            names: [
                { name: 'Atreyu', joinPhrase: ' vs. ', artist: null },
                { name: 'Soulfly', joinPhrase: ' feat. ', artist: null },
                { name: 'Max Cavalera', joinPhrase: '', artist: null }
            ]
        })
    };

    lib.deduplicateACFromObservable(this.recordingModel.artistCredit, 0);
}, () => {
    const ac = this.recordingModel.artistCredit();
    assert.strictEqual(ac.names.length, 3);
    assert.strictEqual(ac.names[0].name, 'Atreyu');
    assert.strictEqual(ac.names[0].joinPhrase, ' vs. ');
    assert.strictEqual(ac.names[1].name, 'Soulfly');
    assert.strictEqual(ac.names[1].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[2].name, 'Max Cavalera');
    assert.strictEqual(ac.names[2].joinPhrase, '');
});

// Case 28
runTestCase('28. Unbracketed feat. with hyphenated remixer ETI (Sweet Escape feat. ひかり - Jafunk Remix)', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_remove_remixers=true';

    this.trackModel = {
        name: makeObservable('Sweet Escape feat. ひかり - Jafunk Remix'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: ', ', artist: { gid: '8ce93222-45d1-4c31-9b49-58f1426e9e6b' } },
                { name: 'Jafunk', joinPhrase: ' & ', artist: { gid: 'e3950364-490a-4852-8880-f74034e92762' } },
                { name: 'ひかり', joinPhrase: '', artist: { gid: '652e65c8-370f-4e0c-bb83-5f512536ba6a' } }
            ]
        })
    };

    lib.cleanEntityModel({
        model: this.trackModel,
        originalTitle: 'Sweet Escape feat. ひかり - Jafunk Remix',
        originalArtists: ['Tokimeki Records', 'Jafunk']
    });

    context.document.cookie = originalCookie;
}, () => {
    const ac = this.trackModel.artistCredit();
    assert.strictEqual(this.trackModel.name(), 'Sweet Escape - Jafunk Remix', 'Should preserve title core and ETI, removing only feat.ひかり');
    assert.strictEqual(ac.names.length, 2, 'Should remove remixer Jafunk from AC');
    assert.strictEqual(ac.names[0].name, 'Tokimeki Records');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'ひかり');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 29
runTestCase('29. Unbracketed feat. with custom non-keyword ETI (Sweet Escape feat. ひかり - Jafunk Special)', () => {
    this.trackModel = {
        name: makeObservable('Sweet Escape feat. ひかり - Jafunk Special'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: '', artist: { gid: '8ce93222-45d1-4c31-9b49-58f1426e9e6b' } }
            ]
        })
    };

    lib.cleanEntityModel({
        model: this.trackModel,
        originalTitle: 'Sweet Escape feat. ひかり - Jafunk Special',
        originalArtists: ['Tokimeki Records']
    });
}, () => {
    const ac = this.trackModel.artistCredit();
    assert.strictEqual(this.trackModel.name(), 'Sweet Escape - Jafunk Special', 'Should preserve title core and custom ETI without deleting title');
    assert.strictEqual(ac.names.length, 2);
    assert.strictEqual(ac.names[0].name, 'Tokimeki Records');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'ひかり');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 30
runTestCase('30. Deduplicate native guessFeat mis-parsed title suffix artist credit (ひかり - Jafunk Remix)', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_remove_remixers=true';

    // Simulate state right after native MB guessFeat ran and appended unlinked "ひかり - Jafunk Remix"
    this.trackModel = {
        name: makeObservable('Sweet Escape feat. ひかり - Jafunk Remix'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: ', ', artist: { gid: '8ce93222-45d1-4c31-9b49-58f1426e9e6b' } },
                { name: 'Jafunk', joinPhrase: ' & ', artist: { gid: 'e3950364-490a-4852-8880-f74034e92762' } },
                { name: 'ひかり', joinPhrase: ' feat. ', artist: { gid: '652e65c8-370f-4e0c-bb83-5f512536ba6a' } },
                { name: 'ひかり - Jafunk Remix', joinPhrase: '', artist: null }
            ]
        })
    };

    lib.cleanTrackModelAfterGuessFeat(
        this.trackModel,
        'Sweet Escape feat. ひかり - Jafunk Remix',
        ['Tokimeki Records', 'Jafunk']
    );

    context.document.cookie = originalCookie;
}, () => {
    const ac = this.trackModel.artistCredit();
    assert.strictEqual(this.trackModel.name(), 'Sweet Escape - Jafunk Remix', 'Should preserve title core and ETI');
    assert.strictEqual(ac.names.length, 2, 'Should remove remixer Jafunk and deduplicate mis-parsedひかり - Jafunk Remix');
    assert.strictEqual(ac.names[0].name, 'Tokimeki Records');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'ひかり');
    assert.strictEqual(ac.names[1].artist.gid, '652e65c8-370f-4e0c-bb83-5f512536ba6a', 'Should keep linked artist node GID');
    assert.strictEqual(ac.names[1].joinPhrase, '');
});

// Case 31
runTestCase('31. Full release and track model guessFeat for Substitution (feat. Julian Perretta)', () => {
    this.track1 = {
        name: makeObservable('Substitution (feat. Julian Perretta)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Purple Disco Machine', joinPhrase: ', ', artist: { gid: 'dc71939a-416f-4804-b031-5749287943f9' } },
                { name: 'Kungs', joinPhrase: ' & ', artist: { gid: 'a125cd83-a379-4935-a7ec-beaa778bad70' } },
                { name: 'Julian Perretta', joinPhrase: '', artist: { gid: '3b8022ff-19c5-46df-9de2-966d0a95b084' } }
            ]
        })
    };
    this.track2 = {
        name: makeObservable('Substitution (feat. Julian Perretta) - Extended'),
        artistCredit: makeObservable({
            names: [
                { name: 'Purple Disco Machine', joinPhrase: ', ', artist: { gid: 'dc71939a-416f-4804-b031-5749287943f9' } },
                { name: 'Kungs', joinPhrase: ' & ', artist: { gid: 'a125cd83-a379-4935-a7ec-beaa778bad70' } },
                { name: 'Julian Perretta', joinPhrase: '', artist: { gid: '3b8022ff-19c5-46df-9de2-966d0a95b084' } }
            ]
        })
    };

    lib.cleanTrackModelAfterGuessFeat(this.track1, 'Substitution (feat. Julian Perretta)', ['Purple Disco Machine', 'Kungs']);
    lib.cleanTrackModelAfterGuessFeat(this.track2, 'Substitution (feat. Julian Perretta) - Extended', ['Purple Disco Machine', 'Kungs']);
}, () => {
    const ac1 = this.track1.artistCredit();
    const ac2 = this.track2.artistCredit();

    assert.strictEqual(this.track1.name(), 'Substitution', 'Track 1 title should strip featured artist clause');
    assert.strictEqual(ac1.names.length, 3);
    assert.strictEqual(ac1.names[0].name, 'Purple Disco Machine');
    assert.strictEqual(ac1.names[0].joinPhrase, ' & ');
    assert.strictEqual(ac1.names[1].name, 'Kungs');
    assert.strictEqual(ac1.names[1].joinPhrase, ' feat. ');
    assert.strictEqual(ac1.names[2].name, 'Julian Perretta');

    assert.strictEqual(this.track2.name(), 'Substitution - Extended', 'Track 2 title should strip featured artist clause while preserving ETI');
    assert.strictEqual(ac2.names.length, 3);
    assert.strictEqual(ac2.names[0].name, 'Purple Disco Machine');
    assert.strictEqual(ac2.names[0].joinPhrase, ' & ');
    assert.strictEqual(ac2.names[1].name, 'Kungs');
    assert.strictEqual(ac2.names[1].joinPhrase, ' feat. ');
    assert.strictEqual(ac2.names[2].name, 'Julian Perretta');
});

// Case 32
runTestCase('32. Single-track release guessFeat with remix removal ON (Mr Sandman (HIGHSOCIETY remix))', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_remove_remixers=true';

    this.release = {
        name: makeObservable('Mr Sandman (feat. Ashliann)'),
        artistCredit: makeObservable({
            names: [
                { name: 'The Lifted', joinPhrase: ' & ', artist: { gid: 'cbd32590-d185-4bc4-b5d6-287c91d323c1' } },
                { name: 'HIGHSOCIETY', joinPhrase: ' feat. ', artist: { gid: '5a1ec222-0457-4979-b465-378ff7a3d318' } },
                { name: 'Ashliann', joinPhrase: '', artist: { gid: '660d2a02-bb15-4763-811f-5b1005a8c408' } }
            ]
        })
    };
    this.track = {
        name: makeObservable('Mr Sandman (HIGHSOCIETY remix)'),
        artistCredit: makeObservable({
            names: [
                { name: 'The Lifted', joinPhrase: ', ', artist: { gid: 'cbd32590-d185-4bc4-b5d6-287c91d323c1' } },
                { name: 'HIGHSOCIETY', joinPhrase: ' feat. ', artist: { gid: '5a1ec222-0457-4979-b465-378ff7a3d318' } },
                { name: 'Ashliann', joinPhrase: '', artist: { gid: '660d2a02-bb15-4763-811f-5b1005a8c408' } }
            ]
        })
    };

    // Simulate release-level remixer removal with combined titles
    lib.deduplicateACFromObservable(this.release.artistCredit);
    const combinedTitles = this.release.name() + ' ' + this.track.name();
    lib.removeRemixersFromAC(this.release.artistCredit, combinedTitles);

    // Track cleanup
    lib.cleanTrackModelAfterGuessFeat(this.track, 'Mr Sandman (HIGHSOCIETY remix)', ['The Lifted', 'HIGHSOCIETY']);

    context.document.cookie = originalCookie;
}, () => {
    const relAc = this.release.artistCredit();
    const trackAc = this.track.artistCredit();

    assert.strictEqual(relAc.names.length, 2, 'Remixer HIGHSOCIETY should be removed from release AC');
    assert.strictEqual(relAc.names[0].name, 'The Lifted');
    assert.strictEqual(relAc.names[0].joinPhrase, ' feat. ', 'Release AC join phrase repaired to feat.');
    assert.strictEqual(relAc.names[1].name, 'Ashliann');

    assert.strictEqual(trackAc.names.length, 2, 'Remixer HIGHSOCIETY should be removed from track AC');
    assert.strictEqual(trackAc.names[0].name, 'The Lifted');
    assert.strictEqual(trackAc.names[0].joinPhrase, ' feat. ', 'Track AC join phrase repaired to feat.');
    assert.strictEqual(trackAc.names[1].name, 'Ashliann');
});

// Case 33
runTestCase('33. Single-track release guessFeat with remix removal OFF (Mr Sandman (HIGHSOCIETY remix))', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_remove_remixers=false';

    this.release = {
        name: makeObservable('Mr Sandman (feat. Ashliann)'),
        artistCredit: makeObservable({
            names: [
                { name: 'The Lifted', joinPhrase: ' & ', artist: { gid: 'cbd32590-d185-4bc4-b5d6-287c91d323c1' } },
                { name: 'HIGHSOCIETY', joinPhrase: ' feat. ', artist: { gid: '5a1ec222-0457-4979-b465-378ff7a3d318' } },
                { name: 'Ashliann', joinPhrase: '', artist: { gid: '660d2a02-bb15-4763-811f-5b1005a8c408' } }
            ]
        })
    };
    this.track = {
        name: makeObservable('Mr Sandman (HIGHSOCIETY remix)'),
        artistCredit: makeObservable({
            names: [
                { name: 'The Lifted', joinPhrase: ', ', artist: { gid: 'cbd32590-d185-4bc4-b5d6-287c91d323c1' } },
                { name: 'HIGHSOCIETY', joinPhrase: ' feat. ', artist: { gid: '5a1ec222-0457-4979-b465-378ff7a3d318' } },
                { name: 'Ashliann', joinPhrase: '', artist: { gid: '660d2a02-bb15-4763-811f-5b1005a8c408' } }
            ]
        })
    };

    lib.deduplicateACFromObservable(this.release.artistCredit);
    lib.cleanTrackModelAfterGuessFeat(this.track, 'Mr Sandman (HIGHSOCIETY remix)', ['The Lifted', 'HIGHSOCIETY']);

    context.document.cookie = originalCookie;
}, () => {
    const relAc = this.release.artistCredit();
    const trackAc = this.track.artistCredit();

    assert.strictEqual(relAc.names.length, 3, 'Release AC retains HIGHSOCIETY when feature is OFF');
    assert.strictEqual(relAc.names[0].name, 'The Lifted');
    assert.strictEqual(relAc.names[0].joinPhrase, ' & ');
    assert.strictEqual(relAc.names[1].name, 'HIGHSOCIETY');
    assert.strictEqual(relAc.names[1].joinPhrase, ' feat. ');

    assert.strictEqual(trackAc.names.length, 3, 'Track AC retains HIGHSOCIETY when feature is OFF');
    assert.strictEqual(trackAc.names[0].name, 'The Lifted');
    assert.strictEqual(trackAc.names[0].joinPhrase, ' & ');
    assert.strictEqual(trackAc.names[1].name, 'HIGHSOCIETY');
    assert.strictEqual(trackAc.names[1].joinPhrase, ' feat. ');
});

// Case 34
runTestCase('34. Multi-title split release title with slash separator (Mirror Mirror / STAR! (feat. Hatsune Miku))', () => {
    this.release = {
        name: makeObservable('Mirror Mirror / STAR! (feat. Hatsune Miku)'),
        artistCredit: makeObservable({
            names: [
                { name: 'YENA', joinPhrase: '', artist: { name: 'YENA', gid: '745c5b92-325f-451d-bd52-e6b95229c776' } }
            ]
        })
    };

    lib.cleanEntityModel({
        model: this.release,
        originalTitle: 'Mirror Mirror / STAR! (feat. Hatsune Miku)',
        originalArtists: ['YENA'],
        input: { value: 'Mirror Mirror / STAR! (feat. Hatsune Miku)', dispatchEvent: () => {} }
    });
}, () => {
    const ac = this.release.artistCredit();
    assert.strictEqual(this.release.name(), 'Mirror Mirror / STAR!', 'Slash-separated split release title preserved without stripping / STAR!');
    assert.strictEqual(ac.names.length, 2, 'Featured artist Hatsune Miku appended to release AC');
    assert.strictEqual(ac.names[0].name, 'YENA');
    assert.strictEqual(ac.names[0].joinPhrase, ' feat. ');
    assert.strictEqual(ac.names[1].name, 'Hatsune Miku');
});

console.log('\n--- Bug Fix Regressions (Cases 40-47) ---');

// Case 40 — Bug 1: [feat. Artist] leaves orphaned [ in title
runTestCase('40. Bug 1: [feat. The Wine Bags] does not leave trailing [ in parseTitleStructure core', () => {
    this.structure = lib.parseTitleStructure(
        'A Fire in Your Blood (An Ode to Daenerys Targaryen) [feat. The Wine Bags]'
    );
}, () => {
    assert.strictEqual(
        this.structure.core,
        'A Fire in Your Blood (An Ode to Daenerys Targaryen)',
        'core must not end with orphaned ['
    );
    assert.strictEqual(this.structure.featured.length, 1);
    assert.strictEqual(this.structure.featured[0].name, 'The Wine Bags');
});

// Case 41 — Bug 2: ft. join keyword normalized to feat. in parseTitleStructure
runTestCase('41. Bug 2: ft. join phrase preserved (not normalized to feat.) in parseTitleStructure', () => {
    this.structure = lib.parseTitleStructure('In the Zone (ft. Example)');
}, () => {
    assert.strictEqual(
        this.structure.joinPhrase,
        ' ft. ',
        'join phrase should preserve original ft. spelling, not be hardcoded to feat.'
    );
    assert.strictEqual(this.structure.featured[0]?.name, 'Example');
});

// Case 42 — Bug 3: release title cleared to "" when feat. is nested inside title segment
runTestCase('42. Bug 3: release title "Encore (Feat. Baxter) [Remixes] (feat. Baxter)" not cleared to ""', () => {
    this.release = {
        name: makeObservable('Encore (Feat. Baxter) [Remixes] (feat. Baxter)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Purple Disco Machine', joinPhrase: '', artist: { gid: 'dc71939a-416f-4804-b031-5749287943f9' } },
                { name: 'Baxter', joinPhrase: ' feat. ', artist: { gid: '7ca890ad-a4f7-4a19-b580-81c98445e51a' } }
            ]
        })
    };
    lib.cleanEntityModel({
        model: this.release,
        originalTitle: 'Encore (Feat. Baxter) [Remixes] (feat. Baxter)',
        originalArtists: ['Purple Disco Machine'],
        input: { value: 'Encore (Feat. Baxter) [Remixes] (feat. Baxter)', dispatchEvent: () => {} }
    });
}, () => {
    assert.notStrictEqual(this.release.name(), '', 'release title must NOT be cleared to empty string');
    assert.ok(
        this.release.name().includes('Encore'),
        `release title should still contain "Encore", got: "${this.release.name()}"`
    );
});

// Case 43 — Bug 4: diacritics block artist GID propagation
runTestCase('43. Bug 4: "Thành Draw" matches "THANHDRAW" via diacritic normalization in GID propagation', () => {
    this.release = {
        artistCredit: makeObservable({
            names: [
                { name: 'Thành Draw', joinPhrase: '', artist: null }
            ]
        }),
        mediums: makeObservable([{
            tracks: makeObservable([{
                artistCredit: makeObservable({
                    names: [
                        { name: 'THANHDRAW', joinPhrase: '', artist: { name: 'THANHDRAW', gid: 'thanh-draw-gid-1234' } }
                    ]
                })
            }])
        }])
    };
    lib.propagateGidsFromTracksToRelease(this.release);
}, () => {
    const ac = this.release.artistCredit();
    assert.strictEqual(
        ac.names[0].artist?.gid,
        'thanh-draw-gid-1234',
        'GID should be propagated from track despite diacritic difference'
    );
});

// Case 44 — Bug 5: Unicode hyphen variants block GID propagation
runTestCase('44. Bug 5: "Tour\u2013Maubourg" (en-dash) matches "Tour-Maubourg" (ASCII hyphen) in GID propagation', () => {
    this.release = {
        artistCredit: makeObservable({
            names: [
                { name: 'Tour-Maubourg', joinPhrase: '', artist: null }
            ]
        }),
        mediums: makeObservable([{
            tracks: makeObservable([{
                artistCredit: makeObservable({
                    names: [
                        { name: 'Tour\u2013Maubourg', joinPhrase: '', artist: { name: 'Tour-Maubourg', gid: 'tour-maubourg-gid-5678' } }
                    ]
                })
            }])
        }])
    };
    lib.propagateGidsFromTracksToRelease(this.release);
}, () => {
    const ac = this.release.artistCredit();
    assert.strictEqual(
        ac.names[0].artist?.gid,
        'tour-maubourg-gid-5678',
        'GID should be propagated from track despite Unicode vs ASCII hyphen difference'
    );
});

// Case 45 — Bug 6: feat artist duplicated when native already added it from release title
runTestCase('45. Bug 6: feat artist not duplicated after cleanTrackModelAfterGuessFeat + dedup', () => {
    this.track = {
        name: makeObservable('So High'),
        artistCredit: makeObservable({
            names: [
                { name: 'Khujo Goodie', joinPhrase: ' feat. ', artist: { gid: 'khujo-gid-81eb1203' } },
                { name: 'James Artissen', joinPhrase: '', artist: { gid: 'james-gid-5678abcd' } }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'So High (feat. James Artissen)',
        ['Khujo Goodie']
    );
    lib.deduplicateACFromObservable(this.track.artistCredit);
}, () => {
    const ac = this.track.artistCredit();
    const jamesCount = ac.names.filter(n => n.name === 'James Artissen').length;
    assert.strictEqual(jamesCount, 1, 'James Artissen should appear exactly once after dedup');
    assert.strictEqual(ac.names.length, 2, 'AC should have exactly 2 entries total');
});

// Case 46 — Bug 7: GID not propagated when track credit-as name differs from artist.name
runTestCase('46. Bug 7: GID propagated via artist.name when credit name differs from canonical name', () => {
    this.release = {
        artistCredit: makeObservable({
            names: [
                { name: 'MCK', joinPhrase: '', artist: null }
            ]
        }),
        mediums: makeObservable([{
            tracks: makeObservable([{
                artistCredit: makeObservable({
                    names: [
                        { name: 'RPT MCK', joinPhrase: '', artist: { name: 'MCK', gid: 'mck-gid-abcd1234' } }
                    ]
                })
            }])
        }])
    };
    lib.propagateGidsFromTracksToRelease(this.release);
}, () => {
    const ac = this.release.artistCredit();
    assert.strictEqual(
        ac.names[0].artist?.gid,
        'mck-gid-abcd1234',
        'GID should be propagated by matching artist.name even when credit-as name differs'
    );
});

// Case 47 — Bug 8: hyphen-delimited subtitle wrongly treated as artist part
runTestCase('47. Bug 8: "BUNKA\u958b\u653e\u533a - Culture open area" \u2014 subtitle not treated as artist part', () => {
    const parts = ['BUNKA\u958b\u653e\u533a', 'Culture open area'];
    const pristineLower = ['wonderful\u2605opportunity!'];
    const editorLower = ['wonderful\u2605opportunity!'];
    const structure = {
        core: 'BUNKA\u958b\u653e\u533a - Culture open area',
        featured: [{ name: 'Kagamine Rin', joinPhrase: ' & ' }, { name: 'Kagamine Len', joinPhrase: '' }],
        joinPhrase: ' feat. ',
        etis: []
    };
    this.result = lib.resolveArtistPartIndex(
        parts, pristineLower, editorLower, structure,
        'BUNKA\u958b\u653e\u533a - Culture open area (feat. Kagamine Rin & Kagamine Len)'
    );
}, () => {
    assert.strictEqual(
        this.result,
        -1,
        'Neither "BUNKA開放区" nor "Culture open area" is a known artist; index should be -1'
    );
});

// Case 48 — Track 13 featured artist deduplication with dots in name (Somebody Lied (feat. H.U.R.T.))
runTestCase('48. Bug 9: "Somebody Lied (feat. H.U.R.T.)" with initial AC "Sevin & H.U.R.T." does not produce duplicate feat.', () => {
    this.track = {
        name: makeObservable('Somebody Lied (feat. H.U.R.T.)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Sevin', joinPhrase: ' & ', artist: { name: 'Sevin', gid: 'c97f0ff8-74b9-41b2-be2e-2b5a334587df' } },
                { name: 'H.U.R.T.', joinPhrase: '', artist: { name: 'H.U.R.T.', gid: 'a89423da-b428-49d6-baaa-99db85a7948e' } }
            ]
        })
    };
    lib.cleanTrackModelAfterGuessFeat(
        this.track,
        'Somebody Lied (feat. H.U.R.T.)',
        ['Sevin', 'H.U.R.T.']
    );
}, () => {
    const ac = this.track.artistCredit();
    const formatted = ac.names.map(n => n.name + (n.joinPhrase ? ` ${n.joinPhrase.trim()} ` : '')).join('');
    assert.strictEqual(
        ac.names.length,
        2,
        `Expected 2 AC nodes, got ${ac.names.length}: ${JSON.stringify(ac.names)}`
    );
    assert.strictEqual(
        ac.names.filter(n => n.joinPhrase.includes('feat')).length,
        1,
        `Expected at most 1 feat joinPhrase, got formatted credit: "${formatted}"`
    );
    assert.notStrictEqual(
        formatted,
        'Sevin feat. H.U.R.T. feat. H.U.R.T.',
        'Artist credit should NOT be "Sevin feat. H.U.R.T. feat. H.U.R.T."'
    );
});

// Case 48: Heavenqueen release patterns
runTestCase('48. [Regression] Release with hyphens/roles in guest credits, self-titled track, and solo suffix', () => {
    const rawTracklist = [
        {
            title: 'Highway of Life (feat. Ross the Boss -Guitar & Igor Kiv - Back vocal)',
            ac: [{ name: 'Heavenqueen', joinPhrase: '' }],
            expectedTitle: 'Highway of Life',
            expectedAC: ['Heavenqueen', 'Ross the Boss -Guitar', 'Igor Kiv - Back vocal']
        },
        {
            title: 'Heavenqueen (feat. Liesbeth Dulcimer & Dima Belf)',
            ac: [{ name: 'Heavenqueen', joinPhrase: '' }],
            expectedTitle: 'Heavenqueen',
            expectedAC: ['Heavenqueen', 'Liesbeth Dulcimer', 'Dima Belf']
        },
        {
            title: 'All Women in Me (feat. Laura Guldenmond, Emma Elvaston, Anna Kiara & Firouzeh Sings)',
            ac: [{ name: 'Heavenqueen', joinPhrase: '' }],
            expectedTitle: 'All Women in Me',
            expectedAC: ['Heavenqueen', 'Laura Guldenmond', 'Emma Elvaston', 'Anna Kiara', 'Firouzeh Sings']
        },
        {
            title: 'Killing the Night (Solo)',
            ac: [{ name: 'Heavenqueen', joinPhrase: '' }],
            expectedTitle: 'Killing the Night (Solo)',
            expectedAC: ['Heavenqueen']
        }
    ];

    rawTracklist.forEach((t, i) => {
        const trackModel = {
            name: makeObservable(t.title),
            artistCredit: makeObservable({ names: JSON.parse(JSON.stringify(t.ac)) })
        };
        lib.cleanTrackModelAfterGuessFeat(
            trackModel,
            t.title,
            ['Heavenqueen'],
            JSON.parse(JSON.stringify(t.ac))
        );
        const actualAC = trackModel.artistCredit().names.map(n => n.name);
        assert.strictEqual(trackModel.name(), t.expectedTitle, `Track ${i + 1} title should match expected`);
        assert.strictEqual(JSON.stringify(actualAC), JSON.stringify(t.expectedAC), `Track ${i + 1} AC should match expected`);
    });
}, () => {});

console.log('\n--- Synthetic Unit & Feature Regressions (Cases 49-53) ---');

// Case 49
runTestCase('49. [Synthetic] Pure transformation engine 5-stage pipeline with explicit options (zero KO/DOM dependencies)', () => {
    // 1. Pure title & AC transformation with options.removeRemixers: true
    const res1 = lib.transformEntityTitleAndCredits({
        title: 'Sweet Escape feat. ひかり - Jafunk Remix',
        acNames: [
            { name: 'Tokimeki Records', joinPhrase: ' & ' },
            { name: 'Jafunk', joinPhrase: '' }
        ],
        knownArtists: ['Tokimeki Records', 'Jafunk'],
        pristineArtists: ['Tokimeki Records', 'Jafunk'],
        options: { removeRemixers: true }
    });
    assert.strictEqual(res1.finalTitle, 'Sweet Escape - Jafunk Remix');
    assert.strictEqual(res1.updatedACNames.length, 2);
    assert.strictEqual(res1.updatedACNames[0].name, 'Tokimeki Records');
    assert.strictEqual(res1.updatedACNames[0].joinPhrase, ' feat. ');
    assert.strictEqual(res1.updatedACNames[1].name, 'ひかり');
    assert.strictEqual(res1.updatedACNames[1].joinPhrase, '');

    // 2. Pure title & AC transformation with options.removeRemixers: false
    const res2 = lib.transformEntityTitleAndCredits({
        title: 'Sweet Escape feat. ひかり - Jafunk Remix',
        acNames: [
            { name: 'Tokimeki Records', joinPhrase: ' & ' },
            { name: 'Jafunk', joinPhrase: '' }
        ],
        knownArtists: ['Tokimeki Records', 'Jafunk'],
        pristineArtists: ['Tokimeki Records', 'Jafunk'],
        options: { removeRemixers: false }
    });
    assert.strictEqual(res2.finalTitle, 'Sweet Escape - Jafunk Remix');
    assert.strictEqual(res2.updatedACNames.length, 3);
    assert.strictEqual(res2.updatedACNames[0].name, 'Tokimeki Records');
    assert.strictEqual(res2.updatedACNames[1].name, 'Jafunk');
    assert.strictEqual(res2.updatedACNames[2].name, 'ひかり');

    // 3. Pure array helpers: removeRemixersFromACList & deduplicateACNamesList
    const filtered = lib.removeRemixersFromACList(
        [{ name: 'The Lifted', joinPhrase: ' & ' }, { name: 'HIGHSOCIETY', joinPhrase: '' }],
        'Mr Sandman (HIGHSOCIETY remix)'
    );
    assert.strictEqual(filtered.length, 1);
    assert.strictEqual(filtered[0].name, 'The Lifted');

    const deduped = lib.deduplicateACNamesList([
        { name: 'W/N', joinPhrase: ' feat. ' },
        { name: '267', joinPhrase: '', artist: { gid: 'gid-123' } },
        { name: '267', joinPhrase: '' }
    ]);
    assert.strictEqual(deduped.length, 2);
    assert.strictEqual(deduped[1].artist.gid, 'gid-123');
}, () => {});

// Case 50
runTestCase('50. [Synthetic] Single-track release syncs more detailed track artist credit to release artist credit', () => {
    const track = {
        name: makeObservable('Sweet Escape'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: ' feat. ', artist: { gid: 'tokimeki-gid', name: 'Tokimeki Records' } },
                { name: 'ひかり', joinPhrase: '', artist: { gid: 'hikari-gid', name: 'ひかり' } }
            ]
        })
    };
    const release = {
        name: makeObservable('Sweet Escape'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: '', artist: { gid: 'tokimeki-gid', name: 'Tokimeki Records' } }
            ]
        }),
        mediums: makeObservable([
            { tracks: makeObservable([track]) }
        ])
    };
    track.medium = { release };

    const modified = lib.syncTrackCreditsToRelease(release);
    assert.strictEqual(modified, true, 'Should modify release credit when track credit is more detailed');
    const releaseAC = release.artistCredit().names;
    assert.strictEqual(releaseAC.length, 2, 'Release AC should have 2 artists');
    assert.strictEqual(releaseAC[0].name, 'Tokimeki Records');
    assert.strictEqual(releaseAC[0].joinPhrase, ' feat. ');
    assert.strictEqual(releaseAC[1].name, 'ひかり');
    assert.strictEqual(releaseAC[1].artist.gid, 'hikari-gid');
}, () => {});

// Case 51
runTestCase('51. [Synthetic] Multi-track release syncs track credit to release when all tracks share identical expanded credit', () => {
    const track1 = {
        name: makeObservable('Track 1'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: ' feat. ', artist: { gid: 'tokimeki-gid' } },
                { name: 'ひかり', joinPhrase: '', artist: { gid: 'hikari-gid' } }
            ]
        })
    };
    const track2 = {
        name: makeObservable('Track 2'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: ' feat. ', artist: { gid: 'tokimeki-gid' } },
                { name: 'ひかり', joinPhrase: '', artist: { gid: 'hikari-gid' } }
            ]
        })
    };
    const release = {
        name: makeObservable('Single EP'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: '' }
            ]
        }),
        mediums: makeObservable([
            { tracks: makeObservable([track1, track2]) }
        ])
    };

    const modified = lib.syncTrackCreditsToRelease(release);
    assert.strictEqual(modified, true, 'Should sync when all tracks share the identical expanded credit');
    assert.strictEqual(release.artistCredit().names.length, 2);
    assert.strictEqual(release.artistCredit().names[1].name, 'ひかり');
}, () => {});

// Case 52
runTestCase('52. [Synthetic] Multi-track release does NOT sync when tracks have differing artist credits', () => {
    const track1 = {
        name: makeObservable('Track 1'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: ' feat. ' },
                { name: 'ひかり', joinPhrase: '' }
            ]
        })
    };
    const track2 = {
        name: makeObservable('Track 2'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: '' }
            ]
        })
    };
    const release = {
        name: makeObservable('Various EP'),
        artistCredit: makeObservable({
            names: [
                { name: 'Tokimeki Records', joinPhrase: '' }
            ]
        }),
        mediums: makeObservable([
            { tracks: makeObservable([track1, track2]) }
        ])
    };

    const modified = lib.syncTrackCreditsToRelease(release);
    assert.strictEqual(modified, false, 'Should not modify release credit when tracks differ');
    assert.strictEqual(release.artistCredit().names.length, 1);
}, () => {});

// Case 53
runTestCase('53. [Synthetic] Guardrail: Does NOT sync when release primary artist differs from track primary artist (e.g. remixer release)', () => {
    const track = {
        name: makeObservable('Original Song (Remix)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Original Artist', joinPhrase: ' feat. ' },
                { name: 'Guest', joinPhrase: '' }
            ]
        })
    };
    const release = {
        name: makeObservable('Original Song (Remix)'),
        artistCredit: makeObservable({
            names: [
                { name: 'Remixer Guy', joinPhrase: '' }
            ]
        }),
        mediums: makeObservable([
            { tracks: makeObservable([track]) }
        ])
    };

    const modified = lib.syncTrackCreditsToRelease(release);
    assert.strictEqual(modified, false, 'Should not overwrite release artist when primary artists differ');
    assert.strictEqual(release.artistCredit().names.length, 1);
    assert.strictEqual(release.artistCredit().names[0].name, 'Remixer Guy');
}, () => {});

// Case 54
runTestCase('54. [Synthetic] Standalone recording remix layout with seeded uploader AC: "Zynthesiren - Ragebait ft. Kasane Teto (Levia Remix)"', () => {
    domMock.cookie = 'guesscase_remove_remixers=true;';
    const postNativeAC = [
        { name: 'Levia', joinPhrase: ' ft. ', artist: null },
        { name: 'Kasane Teto (Levia Remix)', joinPhrase: '', artist: null }
    ];
    const model = {
        name: makeObservable('Zynthesiren - Ragebait'),
        artistCredit: makeObservable({ names: postNativeAC })
    };
    lib.cleanEntityModel({
        model,
        originalTitle: 'Zynthesiren - Ragebait ft. Kasane Teto (Levia Remix)',
        originalArtists: ['Levia'],
        input: { value: 'Zynthesiren - Ragebait', dispatchEvent: () => {} }
    });
    const ac = model.artistCredit().names;
    assert.strictEqual(model.name(), 'Ragebait (Levia Remix)', 'Title should be Ragebait (Levia Remix)');
    assert.strictEqual(ac.length, 2, 'AC should have 2 artists (Zynthesiren feat. Kasane Teto)');
    assert.strictEqual(ac[0].name, 'Zynthesiren');
    assert.strictEqual(ac[0].joinPhrase, ' ft. ');
    assert.strictEqual(ac[1].name, 'Kasane Teto');
    assert.strictEqual(ac[1].joinPhrase, '');
}, () => {});

// Case 55
runTestCase('55. [Synthetic] Standalone recording remix layout with linked uploader GID: "NOS - SINCERE SERENITY ft. Kasane Teto (Levia Remix)"', () => {
    domMock.cookie = 'guesscase_remove_remixers=true;';
    const postNativeAC = [
        { name: 'Levia', joinPhrase: ' ft. ', artist: { id: 2815802, gid: 'b2188184-40ca-4b1b-890c-a70680c3deb5', name: 'Levia' } },
        { name: 'Kasane Teto (Levia Remix)', joinPhrase: '', artist: null }
    ];
    const model = {
        name: makeObservable('NOS - SINCERE SERENITY'),
        artistCredit: makeObservable({ names: postNativeAC })
    };
    lib.cleanEntityModel({
        model,
        originalTitle: 'NOS - SINCERE SERENITY ft. Kasane Teto (Levia Remix)',
        originalArtists: ['Levia'],
        input: { value: 'NOS - SINCERE SERENITY', dispatchEvent: () => {} }
    });
    const ac = model.artistCredit().names;
    assert.strictEqual(model.name(), 'SINCERE SERENITY (Levia Remix)', 'Title should be SINCERE SERENITY (Levia Remix)');
    assert.strictEqual(ac.length, 2, 'AC should have 2 artists (NOS feat. Kasane Teto)');
    assert.strictEqual(ac[0].name, 'NOS');
    assert.strictEqual(ac[0].joinPhrase, ' ft. ');
    assert.strictEqual(ac[1].name, 'Kasane Teto');
    assert.strictEqual(ac[1].joinPhrase, '');
}, () => {});

// Case 56
runTestCase('56. [Synthetic] Standalone recording remix without featured artist: "Zynthesiren - Ragebait (Levia Remix)" with seeded uploader AC', () => {
    domMock.cookie = 'guesscase_remove_remixers=true;';
    const postNativeAC = [
        { name: 'Levia', joinPhrase: '', artist: null }
    ];
    const model = {
        name: makeObservable('Zynthesiren - Ragebait (Levia Remix)'),
        artistCredit: makeObservable({ names: postNativeAC })
    };
    lib.cleanEntityModel({
        model,
        originalTitle: 'Zynthesiren - Ragebait (Levia Remix)',
        originalArtists: ['Levia'],
        input: { value: 'Zynthesiren - Ragebait (Levia Remix)', dispatchEvent: () => {} }
    });
    const ac = model.artistCredit().names;
    assert.strictEqual(model.name(), 'Ragebait (Levia Remix)', 'Title should be Ragebait (Levia Remix)');
    assert.strictEqual(ac.length, 1, 'AC should have 1 artist (Zynthesiren)');
    assert.strictEqual(ac[0].name, 'Zynthesiren');
    assert.strictEqual(ac[0].joinPhrase, '');
}, () => {});

// Case 57
runTestCase('57. [Synthetic] parseTitleStructure preserves whitespace boundaries between tokens when removing feature clauses', () => {
    const structure = lib.parseTitleStructure('Track Title[feat. Guest]Live');
    assert.strictEqual(structure.core, 'Track Title Live');
    assert.strictEqual(structure.featured.length, 1);
    assert.strictEqual(structure.featured[0].name, 'Guest');

    const structure2 = lib.parseTitleStructure('Track Title [feat. Guest] (Remix)');
    assert.strictEqual(structure2.core, 'Track Title');
    assert.strictEqual(structure2.etis.length, 1);
    assert.strictEqual(structure2.etis[0], '(Remix)');
    assert.strictEqual(structure2.featured.length, 1);
    assert.strictEqual(structure2.featured[0].name, 'Guest');
}, () => {});

// Case 58
runTestCase('58. [Synthetic] applyAdvancedRules restores all occurrences of CamelCase words globally', () => {
    const originalCookie = context.document.cookie;
    context.document.cookie = 'guesscase_keepuppercase=true';

    const inputTitle = 'iPad vs. iPad: Why iPad Beats Other Tablets';
    const postNativeTitle = 'Ipad vs. Ipad: Why Ipad Beats Other Tablets';

    const res = lib.applyAdvancedRules(postNativeTitle, inputTitle);
    context.document.cookie = originalCookie;

    assert.strictEqual(res, 'iPad vs. iPad: Why iPad Beats Other Tablets');
}, () => {});

// Case 59
runTestCase('59. [Synthetic] applyAdvancedRules handles collated ETI lowercasing and preserves ALL CAPS with keepUpperCase', () => {
    const originalCookie = context.document.cookie;

    // Normal lowercasing
    context.document.cookie = 'guesscase_keepuppercase=false';
    const res1 = lib.applyAdvancedRules('My Song (Official Video, Slowed & Reverb)');
    assert.strictEqual(res1, 'My Song (official video, slowed & reverb)');

    // keepUpperCase preserves all-caps phrases
    context.document.cookie = 'guesscase_keepuppercase=true';
    const res2 = lib.applyAdvancedRules('My Song (OFFICIAL VIDEO) (Official Lyric Video)');
    assert.strictEqual(res2, 'My Song (OFFICIAL VIDEO) (official lyric video)');

    context.document.cookie = originalCookie;
}, () => {});

// Case 60
runTestCase('60. [Synthetic] propagateGidsFromTracksToRelease propagates GIDs to unlinked artist stubs ({ id: null, gid: null })', () => {
    const track = {
        name: makeObservable('Song'),
        artistCredit: makeObservable({
            names: [
                { name: 'Artist A', joinPhrase: '', artist: { id: 12345, gid: 'artist-a-gid', name: 'Artist A' } }
            ]
        })
    };
    const release = {
        name: makeObservable('Album'),
        artistCredit: makeObservable({
            names: [
                { name: 'Artist A', joinPhrase: '', artist: { id: null, gid: null, name: 'Artist A' } }
            ]
        }),
        mediums: makeObservable([
            { tracks: makeObservable([track]) }
        ])
    };

    lib.propagateGidsFromTracksToRelease(release);
    const releaseNames = release.artistCredit().names;
    assert.strictEqual(releaseNames[0].artist?.gid, 'artist-a-gid', 'GID was propagated to unlinked artist stub');
}, () => {});

// Case 61
runTestCase('61. [Unit] cleanTokenBoundaries strips directional isolates and @handles unless known with @', () => {
    assert.strictEqual(lib.cleanTokenBoundaries('\u2068@CottontailVAMusic\u2069'), 'CottontailVAMusic', 'Strips isolates and leading @');
    assert.strictEqual(lib.cleanTokenBoundaries('\u2068@Home\u2069', ['@Home']), '@Home', 'Preserves @ when knownArtists literally includes @Home');
    assert.strictEqual(lib.cleanTokenBoundaries('Artist@Home'), 'Artist@Home', 'Leaves mid-string @ untouched');

    // Mid-string @ must not be collapsed during comparison matching
    const res = lib.transformEntityTitleAndCredits({
        title: 'Artist@Home - Song',
        acNames: [{ name: 'ArtistHome', joinPhrase: '', artist: null }],
        pristineArtists: ['ArtistHome'],
        editorArtists: ['ArtistHome']
    });
    assert.strictEqual(res.finalTitle, 'Artist@Home - Song', 'Mid-string @ should not match ArtistHome');
}, () => {});

// Case 62
runTestCase('62. [Synthetic] Directional isolates and @handle match seeded artist and clean feat handles', () => {
    const struct = lib.parseTitleStructure('Song ft. @CougarMacDowall', []);
    assert.strictEqual(struct.featured.length, 1);
    assert.strictEqual(struct.featured[0].name, 'CougarMacDowall');
    assert.strictEqual(struct.joinPhrase, ' ft. ');

    const res = lib.transformEntityTitleAndCredits({
        title: 'Song | \u2068@CottontailVAMusic\u2069 & \u2068@Yoclesh\u2069',
        acNames: [{ name: 'Yoclesh', joinPhrase: '', artist: { id: 1, gid: 'yoclesh-gid', name: 'Yoclesh' } }],
        pristineArtists: ['Yoclesh'],
        editorArtists: ['Yoclesh']
    });
    assert.strictEqual(res.finalTitle, 'Song');
    assert.strictEqual(res.updatedACNames.length, 2);
    assert.strictEqual(res.updatedACNames[0].name, 'CottontailVAMusic');
    assert.strictEqual(res.updatedACNames[0].joinPhrase, ' & ');
    assert.strictEqual(res.updatedACNames[0].artist, null);
    assert.strictEqual(res.updatedACNames[1].name, 'Yoclesh');
    assert.strictEqual(res.updatedACNames[1].joinPhrase, '');
    assert.strictEqual(res.updatedACNames[1].artist?.gid, 'yoclesh-gid');
}, () => {});

// Case 63
runTestCase('63. [Synthetic] Cover by attribution prefix is stripped from extracted artist segment', () => {
    const res = lib.transformEntityTitleAndCredits({
        title: 'Song | Cover by @Yoclesh',
        acNames: [{ name: 'Yoclesh', joinPhrase: '', artist: { id: 1, gid: 'yoclesh-gid', name: 'Yoclesh' } }],
        pristineArtists: ['Yoclesh'],
        editorArtists: ['Yoclesh']
    });
    assert.strictEqual(res.finalTitle, 'Song');
    assert.strictEqual(res.updatedACNames.length, 1);
    assert.strictEqual(res.updatedACNames[0].name, 'Yoclesh');
    assert.strictEqual(res.updatedACNames[0].joinPhrase, '');
    assert.strictEqual(res.updatedACNames[0].artist?.gid, 'yoclesh-gid');
}, () => {});

// Case 64
runTestCase('64. [Synthetic] Non-artist single-part title containing Cover by is left untouched', () => {
    const res = lib.transformEntityTitleAndCredits({
        title: 'Under Cover by Night',
        acNames: [{ name: 'Unknown Artist', joinPhrase: '', artist: null }],
        pristineArtists: ['Unknown Artist'],
        editorArtists: ['Unknown Artist']
    });
    assert.strictEqual(res.finalTitle, 'Under Cover by Night');
    assert.strictEqual(res.modified, false);
}, () => {});

// Case 65
runTestCase('65. [Synthetic] Cover @handles and isolates extract ordered AC with MBID preserved and unlinked native stub cleaned', () => {
    const rawTitle = 'Bring Me To Life  - Evanescence | Cover by \u2068@CottontailVAMusic\u2069 & \u2068@Yoclesh\u2069 ft. @CougarMacDowall';
    const res = lib.transformEntityTitleAndCredits({
        title: rawTitle,
        acNames: [
            { name: 'Yoclesh', joinPhrase: ' ft. ', artist: { id: 123, gid: 'f91bd091-1168-4582-95de-432548b7c926', name: 'Yoclesh' } },
            { name: '@CougarMacDowall', joinPhrase: '', artist: null }
        ],
        knownArtists: ['Yoclesh', '@CougarMacDowall'],
        pristineArtists: ['Yoclesh'],
        editorArtists: ['Yoclesh', '@CougarMacDowall']
    });
    assert.strictEqual(res.finalTitle, 'Bring Me To Life - Evanescence');
    assert.strictEqual(res.updatedACNames.length, 3);
    assert.strictEqual(res.updatedACNames[0].name, 'CottontailVAMusic');
    assert.strictEqual(res.updatedACNames[0].joinPhrase, ' & ');
    assert.strictEqual(res.updatedACNames[0].artist, null);
    assert.strictEqual(res.updatedACNames[1].name, 'Yoclesh');
    assert.strictEqual(res.updatedACNames[1].joinPhrase, ' ft. ');
    assert.strictEqual(res.updatedACNames[1].artist?.gid, 'f91bd091-1168-4582-95de-432548b7c926');
    assert.strictEqual(res.updatedACNames[2].name, 'CougarMacDowall');
    assert.strictEqual(res.updatedACNames[2].joinPhrase, '');
    assert.strictEqual(res.updatedACNames[2].artist, null);
}, () => {});

// Case 67
runTestCase('67. [Synthetic] mergeArtistCredits cleans @handles and isolates when primary artist is absent from title', () => {
    const res = lib.transformEntityTitleAndCredits({
        title: 'Song ft. \u2068@Yoclesh\u2069 & @CougarMacDowall',
        acNames: [
            { name: 'SomeArtist', joinPhrase: ' ft. ', artist: { id: 1, gid: 'some-gid', name: 'SomeArtist' } },
            { name: '\u2068@Yoclesh\u2069', joinPhrase: ' & ', artist: null },
            { name: '@CougarMacDowall', joinPhrase: '', artist: null }
        ],
        knownArtists: ['SomeArtist', '\u2068@Yoclesh\u2069', '@CougarMacDowall'],
        pristineArtists: ['SomeArtist'],
        editorArtists: ['SomeArtist', '\u2068@Yoclesh\u2069', '@CougarMacDowall']
    });
    assert.strictEqual(res.finalTitle, 'Song');
    assert.strictEqual(res.updatedACNames.length, 3);
    assert.strictEqual(res.updatedACNames[0].name, 'SomeArtist');
    assert.strictEqual(res.updatedACNames[0].joinPhrase, ' ft. ');
    assert.strictEqual(res.updatedACNames[1].name, 'Yoclesh');
    assert.strictEqual(res.updatedACNames[1].joinPhrase, ' & ');
    assert.strictEqual(res.updatedACNames[2].name, 'CougarMacDowall');
    assert.strictEqual(res.updatedACNames[2].joinPhrase, '');
}, () => {});

// Case 68
runTestCase('68. [Synthetic] mapParsedToCurrentArtist strips isolates and @ even when native guessFeat linked an MB artist via similarity.js', () => {
    const res = lib.transformEntityTitleAndCredits({
        title: 'Song ft. \u2068@Yoclesh\u2069 & \u2068@CottontailVAMusic\u2069',
        acNames: [
            { name: 'SomeArtist', joinPhrase: ' ft. ', artist: { id: 1, gid: 'some-gid', name: 'SomeArtist' } },
            { name: '\u2068@Yoclesh\u2069', joinPhrase: ' & ', artist: { id: 123, gid: 'f91bd091-1168-4582-95de-432548b7c926', name: 'Yoclesh' } },
            { name: '\u2068@CottontailVAMusic\u2069', joinPhrase: '', artist: null }
        ],
        knownArtists: ['SomeArtist', 'Yoclesh', '\u2068@Yoclesh\u2069', '\u2068@CottontailVAMusic\u2069'],
        pristineArtists: ['SomeArtist'],
        editorArtists: ['SomeArtist', 'Yoclesh', '\u2068@Yoclesh\u2069', '\u2068@CottontailVAMusic\u2069']
    });
    assert.strictEqual(res.finalTitle, 'Song');
    assert.strictEqual(res.updatedACNames.length, 3);
    assert.strictEqual(res.updatedACNames[1].name, 'Yoclesh');
    assert.strictEqual(res.updatedACNames[1].artist?.gid, 'f91bd091-1168-4582-95de-432548b7c926');
    assert.strictEqual(res.updatedACNames[2].name, 'CottontailVAMusic');
}, () => {});

// Case 69
runTestCase('69. [Synthetic] Preserves seeded @Home across standalone recording Guess Feat (getCurrentArtistNames -> parseArtistNamesFromString -> cleanEntityModel)', () => {
    const origSetTimeout = context.setTimeout;
    const queuedTimers = [];
    context.setTimeout = (cb) => { queuedTimers.push(cb); };
    try {
        const input = { value: 'Song - @Home ft. @Guest', dispatchEvent: () => {} };
        const buttonListeners = {};
        const button = {
            dataset: {},
            closest: () => ({ querySelector: () => input }),
            addEventListener: (type, fn) => {
                (buttonListeners[type] = buttonListeners[type] || []).push(fn);
            }
        };
        const sourceEntity = {
            name: makeObservable('Song - @Home ft. @Guest'),
            artistCredit: makeObservable({
                names: [{ name: '@Home', joinPhrase: '', artist: null }]
            })
        };
        context.window.MB = {
            getSourceEntityInstance: () => sourceEntity
        };

        lib.enhanceReleaseGuessFeat(button);
        // Click triggers capture of originalTitle and originalArtists via getCurrentArtistNames()
        for (const fn of (buttonListeners.click || [])) {
            fn({});
        }
        // Simulate native guessFeat running before the 100ms timeout
        input.value = 'Song - @Home';
        sourceEntity.name('Song - @Home');
        sourceEntity.artistCredit({
            names: [
                { name: '@Home', joinPhrase: ' ft. ', artist: null },
                { name: '@Guest', joinPhrase: '', artist: null }
            ]
        });
        while (queuedTimers.length) {
            queuedTimers.shift()();
        }

        const updated = sourceEntity.artistCredit().names;
        assert.strictEqual(sourceEntity.name(), 'Song');
        assert.strictEqual(updated.length, 2);
        assert.strictEqual(updated[0].name, '@Home', 'Seeded @Home must keep leading @');
        assert.strictEqual(updated[0].joinPhrase, ' ft. ');
        assert.strictEqual(updated[1].name, 'Guest', 'Unseeded @Guest handle must strip @');
    } finally {
        context.setTimeout = origSetTimeout;
        delete context.window.MB;
    }
}, () => {});

// Case 70
runTestCase('70. [Synthetic] Literal artist named "Cover by Night" is matched intact before attribution stripping', () => {
    const res = lib.transformEntityTitleAndCredits({
        title: 'My Song - Cover by Night',
        acNames: [{ name: 'Cover by Night', joinPhrase: '', artist: null }],
        knownArtists: ['Cover by Night'],
        pristineArtists: ['Cover by Night'],
        editorArtists: ['Cover by Night']
    });
    assert.strictEqual(res.finalTitle, 'My Song');
    assert.strictEqual(res.updatedACNames.length, 1);
    assert.strictEqual(res.updatedACNames[0].name, 'Cover by Night');
}, () => {});

console.log('\n--- Scenario B: Knockout Observable is Unavailable (DOM Fallback) ---');



runTestCase('35. [Synthetic] DOM fallback title cleaning without Knockout observable (featured artist)', () => {
    this.input = { value: 'Substitution (feat. Julian Perretta)', dispatchEvent: () => {} };
    this.button = { querySelector: () => null };
    lib.removeArtistFromTitle(this.input, this.button);
}, () => {
    assert.strictEqual(this.input.value, 'Substitution', 'Featured artist removed from DOM input value in fallback mode');
});

runTestCase('36. [Synthetic] DOM fallback title cleaning without Knockout observable (multiple featured artists)', () => {
    this.input = { value: 'Substitution (feat. Julian Perretta & Kungs)', dispatchEvent: () => {} };
    this.button = { querySelector: () => null };
    lib.removeArtistFromTitle(this.input, this.button);
}, () => {
    assert.strictEqual(this.input.value, 'Substitution', 'Multiple featured artists removed from DOM input value in fallback mode');
});

// --- Scenario C: Native musicbrainz-server Integration (End-to-End) ---
//
// guessFeat.js uses ESM + external deps (balanced-match, jquery, etc.) so it
// cannot be vm.runInContext'd directly. Instead, we inline-port the pure
// algorithmic core — featRegex, collabRegex, extractFeatCredits — which is
// self-contained and has no side-effects. The MB source file is verified to
// exist first; if absent (different machine), Scenario C is skipped gracefully.
const mbGuessFeatPath = path.resolve(__dirname, '../../musicbrainz-server/root/static/scripts/edit/utility/guessFeat.js');
const mbServerAvailable = fs.existsSync(mbGuessFeatPath);

if (mbServerAvailable) {
    console.log('\n--- Scenario C: Native musicbrainz-server Integration (End-to-End) ---');
    console.log(`Using native source: ${mbGuessFeatPath}`);

    // -------------------------------------------------------------------------
    // Inline port of MB's pure extractFeatCredits logic.
    // Sourced from: root/static/scripts/edit/utility/guessFeat.js
    // Only the regex constants and pure extraction functions are ported;
    // artist-similarity matching (getSimilarity, MIN_NAME_SIMILARITY) is
    // excluded because we test with known artist names only.
    // -------------------------------------------------------------------------
    const featRegex = /(?:^\s*|[,，－-]\s*|\s+)((?:ft|feat|ｆｔ|ｆｅａｔ)(?:[.．]|(?=\s))|(?:featuring|ｆｅａｔｕｒｉｎｇ)(?=\s))\s*/i;
    const featQuickTestRegex = /ft|feat|ｆｔ|ｆｅａｔ/i;
    const collabRegex = /([,，]?\s+(?:&|and|et|＆|ａｎｄ|ｅｔ)\s+|、|[,，;；]\s+|\s*[/／]\s*|\s+(?:vs|ｖｓ)[.．]\s+)/i;

    const cleanStr = (str) => (str ?? '').replace(/\s+/g, ' ').trim();

    /**
     * Port of MB's `expandCredit`. Since we test with controlled artist names
     * and no similarity DB, we simply split on collabRegex and return name nodes.
     */
    function expandCredit(fullName) {
        const cleaned = cleanStr(fullName);
        const splitParts = cleaned.split(collabRegex);
        const result = [];
        for (let i = 0; i < splitParts.length; i += 2) {
            const name = cleanStr(splitParts[i]);
            if (name) {
                result.push({ name, joinPhrase: cleanStr(splitParts[i + 1]) || ' & ' });
            }
        }
        if (result.length > 0) result[result.length - 1].joinPhrase = '';
        return result;
    }

    /**
     * Port of MB's `extractNonBracketedFeatCredits`.
     */
    function extractNonBracketedFeatCredits(str) {
        const parts = str.split(featRegex).map(cleanStr);
        const name = cleanStr(parts[0]);
        const joinPhrase = parts.length < 2 ? '' : ` ${cleanStr(parts[1]).toLowerCase().replace(/^feat$/, 'feat.')} `;
        const artistCredit = parts
            .splice(2)
            .filter((value, key) => value && key % 2 === 0)
            .flatMap(c => expandCredit(c));
        return { name, joinPhrase, artistCredit };
    }

    /**
     * Port of MB's `extractFeatCredits` (bracket-handling omitted for brevity;
     * all test cases use parenthetical brackets which the non-bracketed extractor
     * handles via the regex).
     */
    function mbExtractFeatCredits(str) {
        if (!featQuickTestRegex.test(str)) {
            return { name: str, joinPhrase: '', artistCredit: [] };
        }
        // Strip surrounding parentheses/brackets containing feat. text
        const bracketFeatRegex = /\s*[\(（\[]([^\)\）\]]*(?:feat|ft)[^\)\）\]]*)[）\)\]]/i;
        const bracketMatch = str.match(bracketFeatRegex);
        let remainder = str;
        let joinPhrase = '';
        let artistCredit = [];

        if (bracketMatch) {
            remainder = cleanStr(str.replace(bracketFeatRegex, ''));
            const inner = extractNonBracketedFeatCredits(bracketMatch[1]);
            joinPhrase = inner.joinPhrase || ' feat. ';
            artistCredit = inner.artistCredit.length ? inner.artistCredit : expandCredit(inner.name);
        } else {
            const m = extractNonBracketedFeatCredits(str);
            remainder = m.name;
            joinPhrase = m.joinPhrase;
            artistCredit = m.artistCredit;
        }

        return { name: cleanStr(remainder), joinPhrase, artistCredit };
    }

    // -------------------------------------------------------------------------
    // Helpers to build mock entities for end-to-end tests
    // -------------------------------------------------------------------------

    /**
     * Builds a mock entity whose state models what MB's guessFeat() would
     * produce AFTER running on the given title. We simulate guessFeat's output
     * by calling mbExtractFeatCredits, then constructing the entity with the
     * already-updated name and artist credit — because our userscript intercepts
     * AFTER guessFeat runs (i.e., it receives the post-guessFeat entity state).
     */
    function buildPostGuessFeatEntity(title, initialACNames) {
        const match = mbExtractFeatCredits(title);

        // Simulate what guessFeat() does to artistCredit.names:
        // appends extracted feat artists, sets join on the last primary artist.
        const acNames = initialACNames.map((n, i) =>
            i === initialACNames.length - 1 ? { ...n, joinPhrase: match.joinPhrase || ' feat. ' } : n
        );
        const allNames = match.artistCredit.length
            ? [...acNames, ...match.artistCredit.map((a, i, arr) => ({
                name: a.name,
                joinPhrase: i === arr.length - 1 ? '' : (a.joinPhrase || ' & '),
                artist: null
            }))]
            : acNames;

        return {
            name: makeObservable(match.name || title),
            artistCredit: makeObservable({ names: allNames })
        };
    }

    // -------------------------------------------------------------------------
    // Test Cases
    // -------------------------------------------------------------------------

    // Case 37
    runTestCase('37. [E2E] mbExtractFeatCredits output matches expected structure for "(feat. X)"', () => {
        this.result = mbExtractFeatCredits('Substitution (feat. Julian Perretta)');
    }, () => {
        assert.strictEqual(this.result.name, 'Substitution', 'Core title extracted correctly');
        assert.ok(this.result.artistCredit.length > 0, 'Featured artist extracted');
        assert.strictEqual(this.result.artistCredit[0].name, 'Julian Perretta', 'Featured artist name correct');
        assert.ok(this.result.joinPhrase.includes('feat'), 'Join phrase contains feat');
    });

    // Case 38
    runTestCase('38. [E2E] mbExtractFeatCredits output matches expected structure for "(feat. X & Y)"', () => {
        this.result = mbExtractFeatCredits('Substitution (feat. Julian Perretta & Kungs)');
    }, () => {
        assert.strictEqual(this.result.name, 'Substitution', 'Core title extracted correctly');
        assert.strictEqual(this.result.artistCredit.length, 2, 'Both featured artists extracted');
        assert.strictEqual(this.result.artistCredit[0].name, 'Julian Perretta', 'First featured artist correct');
        assert.strictEqual(this.result.artistCredit[1].name, 'Kungs', 'Second featured artist correct');
        assert.strictEqual(this.result.artistCredit[1].joinPhrase, '', 'Last featured artist join phrase is empty');
    });

    // Case 39
    runTestCase('39. [E2E] Full post-guessFeat interceptor pipeline handles simulated guessFeat output correctly', () => {
        // Step 1: Run mbExtractFeatCredits on the raw title (simulating what guessFeat does server-side)
        const rawTitle = 'Substitution (feat. Julian Perretta)';
        const mbResult = mbExtractFeatCredits(rawTitle);

        // Step 2: Build post-guessFeat entity state
        // guessFeat() would have set entity.name = 'Substitution' and appended Julian Perretta to AC
        const initialACNames = [
            { name: 'Purple Disco Machine', joinPhrase: mbResult.joinPhrase || ' feat. ', artist: { gid: 'dc71939a-416f-4804-b031-5749287943f9' } }
        ];
        const featNames = mbResult.artistCredit.map((a, i, arr) => ({
            name: a.name,
            joinPhrase: i === arr.length - 1 ? '' : (a.joinPhrase || ' & '),
            artist: null
        }));

        this.release = {
            name: makeObservable(mbResult.name),
            artistCredit: makeObservable({ names: [...initialACNames, ...featNames] })
        };

        // Step 3: Run our interceptor pipeline — deduplicateACFromObservable → cleanEntityModel
        // (same sequence enhanceReleaseGuessFeat fires in the setTimeout callback for a release)
        lib.deduplicateACFromObservable(this.release.artistCredit, mbResult.artistCredit.length);
        lib.cleanEntityModel({
            model: this.release,
            originalTitle: rawTitle,
            originalArtists: ['Purple Disco Machine'],
            input: { value: mbResult.name, dispatchEvent: () => {} }
        });
    }, () => {
        const ac = this.release.artistCredit();
        const names = ac.names.map(n => n.name);
        assert.ok(names.includes('Purple Disco Machine'), 'Primary artist Purple Disco Machine retained in AC');
        assert.ok(names.includes('Julian Perretta'), 'Featured artist Julian Perretta retained in AC');
        assert.strictEqual(this.release.name(), 'Substitution', 'Release title cleaned to core after interceptor pipeline');
        const featBoundary = ac.names.find(n => n.name === 'Purple Disco Machine');
        assert.ok(featBoundary, 'Purple Disco Machine node present');
        assert.ok(
            featBoundary.joinPhrase.toLowerCase().includes('feat') || featBoundary.joinPhrase.includes('&'),
            `Join phrase at feat boundary is correct (got: "${featBoundary.joinPhrase}")`
        );
    });

    // Case 57
    runTestCase('57. [E2E] Standalone recording remix E2E with native guessFeat simulation: "Zynthesiren - Ragebait ft. Kasane Teto (Levia Remix)"', () => {
        domMock.cookie = 'guesscase_remove_remixers=true';
        const rawTitle = 'Zynthesiren - Ragebait ft. Kasane Teto (Levia Remix)';
        const initialACNames = [
            { name: 'Levia', joinPhrase: '', artist: null }
        ];

        const postNativeEntity = buildPostGuessFeatEntity(rawTitle, initialACNames);

        lib.cleanEntityModel({
            model: postNativeEntity,
            originalTitle: rawTitle,
            originalArtists: ['Levia'],
            input: { value: postNativeEntity.name(), dispatchEvent: () => {} }
        });
        this.entity = postNativeEntity;
    }, () => {
        const ac = this.entity.artistCredit().names;
        assert.strictEqual(this.entity.name(), 'Ragebait (Levia Remix)', 'Title cleaned to Ragebait (Levia Remix)');
        assert.strictEqual(ac.length, 2, 'AC contains 2 artists');
        assert.strictEqual(ac[0].name, 'Zynthesiren');
        assert.strictEqual(ac[0].joinPhrase.trim(), 'ft.');
        assert.strictEqual(ac[1].name, 'Kasane Teto');
        assert.strictEqual(ac[1].joinPhrase, '');
    });

    // Case 58
    runTestCase('58. [E2E] Standalone recording remix E2E with linked GID & native guessFeat simulation: "NOS - SINCERE SERENITY ft. Kasane Teto (Levia Remix)"', () => {
        domMock.cookie = 'guesscase_remove_remixers=true';
        const rawTitle = 'NOS - SINCERE SERENITY ft. Kasane Teto (Levia Remix)';
        const initialACNames = [
            { name: 'Levia', joinPhrase: '', artist: { id: 2815802, gid: 'b2188184-40ca-4b1b-890c-a70680c3deb5', name: 'Levia' } }
        ];

        const postNativeEntity = buildPostGuessFeatEntity(rawTitle, initialACNames);

        lib.cleanEntityModel({
            model: postNativeEntity,
            originalTitle: rawTitle,
            originalArtists: ['Levia'],
            input: { value: postNativeEntity.name(), dispatchEvent: () => {} }
        });
        this.entity = postNativeEntity;
    }, () => {
        const ac = this.entity.artistCredit().names;
        assert.strictEqual(this.entity.name(), 'SINCERE SERENITY (Levia Remix)', 'Title cleaned to SINCERE SERENITY (Levia Remix)');
        assert.strictEqual(ac.length, 2, 'AC contains 2 artists');
        assert.strictEqual(ac[0].name, 'NOS');
        assert.strictEqual(ac[0].joinPhrase.trim(), 'ft.');
        assert.strictEqual(ac[1].name, 'Kasane Teto');
        assert.strictEqual(ac[1].joinPhrase, '');
    });

    // Case 59
    runTestCase('59. [Regression] Pipe separator with seeded artist and featured artist: "MOONFOX (Original Song) | David Johnson Kim feat. KNVWN"', () => {
        const rawTitle = 'MOONFOX (Original Song) | David Johnson Kim feat. KNVWN';
        const initialACNames = [
            { name: 'David Johnson Kim', joinPhrase: '', artist: null }
        ];

        const postNativeEntity = buildPostGuessFeatEntity(rawTitle, initialACNames);

        lib.cleanEntityModel({
            model: postNativeEntity,
            originalTitle: rawTitle,
            originalArtists: ['David Johnson Kim'],
            input: { value: postNativeEntity.name(), dispatchEvent: () => {} }
        });
        this.entity = postNativeEntity;
    }, () => {
        const ac = this.entity.artistCredit().names;
        assert.strictEqual(this.entity.name(), 'MOONFOX (Original Song)', 'Title cleaned to MOONFOX (Original Song)');
        assert.strictEqual(ac.length, 2, 'AC contains 2 artists');
        assert.strictEqual(ac[0].name, 'David Johnson Kim');
        assert.strictEqual(ac[0].joinPhrase.trim(), 'feat.');
        assert.strictEqual(ac[1].name, 'KNVWN');
        assert.strictEqual(ac[1].joinPhrase, '');
    });

    // Case 66
    runTestCase('66. [E2E] Standalone recording Cover by @handles and directional isolates with seeded Yoclesh MBID', () => {
        const rawTitle = 'Bring Me To Life  - Evanescence | Cover by \u2068@CottontailVAMusic\u2069 & \u2068@Yoclesh\u2069 ft. @CougarMacDowall';
        const initialACNames = [
            { name: 'Yoclesh', joinPhrase: '', artist: { id: 123, gid: 'f91bd091-1168-4582-95de-432548b7c926', name: 'Yoclesh' } }
        ];

        const postNativeEntity = buildPostGuessFeatEntity(rawTitle, initialACNames);

        lib.cleanEntityModel({
            model: postNativeEntity,
            originalTitle: rawTitle,
            originalArtists: ['Yoclesh'],
            input: { value: postNativeEntity.name(), dispatchEvent: () => {} }
        });
        this.entity = postNativeEntity;
    }, () => {
        const ac = this.entity.artistCredit().names;
        assert.strictEqual(this.entity.name(), 'Bring Me To Life - Evanescence');
        assert.strictEqual(ac.length, 3);
        assert.strictEqual(ac[0].name, 'CottontailVAMusic');
        assert.strictEqual(ac[0].joinPhrase, ' & ');
        assert.strictEqual(ac[0].artist, null);
        assert.strictEqual(ac[1].name, 'Yoclesh');
        assert.strictEqual(ac[1].joinPhrase, ' ft. ');
        assert.strictEqual(ac[1].artist?.gid, 'f91bd091-1168-4582-95de-432548b7c926');
        assert.strictEqual(ac[2].name, 'CougarMacDowall');
        assert.strictEqual(ac[2].joinPhrase, '');
        assert.strictEqual(ac[2].artist, null);
    });

} else {
    logSection('--- Scenario C: Skipped (musicbrainz-server not available at expected path) ---');
}

logSection('--- Scenario D: Apollo Editor Conflict (Release Title Guess Case) ---');

runTestCase('60. [Regression] Release title guess case should not revert on mouseleave when Apollo stops click propagation at window capture', () => {
    const originalSetTimeout = context.setTimeout;
    const queuedTimers = [];
    context.setTimeout = (cb) => {
        queuedTimers.push(cb);
    };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const inputListeners = {};
        const classes = new Set();
        const input = {
            id: 'name',
            name: 'name',
            value: 'some title (Official Video)',
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
            },
            focus: () => {},
            setSelectionRange: () => {},
            addEventListener: (type, fn) => {
                (inputListeners[type] = inputListeners[type] || []).push(fn);
            },
            dispatchEvent: (ev) => {
                for (const fn of (inputListeners[ev.type] || [])) {
                    fn(ev);
                }
            },
        };

        const buttonListeners = {};
        const button = {
            dataset: {},
            title: 'Guess case',
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => input } : sel.includes('.guesscase-title') ? button : null),
            addEventListener: (type, fn) => {
                (buttonListeners[type] = buttonListeners[type] || []).push(fn);
            },
        };

        // Simulate Apollo Editor's window-level capture click handler registered before Guess Case Improver
        windowListeners.capture.click = windowListeners.capture.click || [];
        const apolloClickHandler = (e) => {
            if (e.target !== button) return;
            e.stopPropagation();
            e.preventDefault();
            input.value = 'Some Title (Official Video)';
            input.dispatchEvent({ type: 'input', isTrusted: false, bubbles: true });
            input.dispatchEvent({ type: 'change', isTrusted: false, bubbles: true });
        };
        windowListeners.capture.click.unshift(apolloClickHandler);

        lib.enhanceReactGuessCase(button);

        // 1. Hover button (Apollo previews, then Guess Case Improver previews)
        input.value = 'Some Title (Official Video)';
        for (const fn of (buttonListeners.mouseenter || [])) {
            fn({ type: 'mouseenter', buttons: 0 });
        }
        flushTimers();
        assert.strictEqual(input.value, 'Some Title (official video)', 'Preview applies advanced rules');

        // 2. Click button (dispatched at window capture first, then button if not stopped)
        let stopped = false;
        const clickEvent = {
            type: 'click',
            target: button,
            stopPropagation: () => { stopped = true; },
            preventDefault: () => {},
        };
        for (const fn of (windowListeners.capture.click || [])) {
            fn(clickEvent);
        }
        if (!stopped) {
            for (const fn of (buttonListeners.click || [])) {
                fn(clickEvent);
            }
        }
        flushTimers();
        assert.strictEqual(input.value, 'Some Title (official video)', 'Click applies advanced rules');

        // 3. Pointer leaves button
        for (const fn of (buttonListeners.mouseleave || [])) {
            fn({ type: 'mouseleave' });
        }
        flushTimers();

        this.finalValue = input.value;
        this.hasPreviewClass = classes.has('preview');
    } finally {
        context.setTimeout = originalSetTimeout;
    }
}, () => {
    assert.strictEqual(this.finalValue, 'Some Title (official video)', 'Value must not revert to original on mouseleave');
    assert.strictEqual(this.hasPreviewClass, false, 'Preview class should be removed after click');
});

runTestCase('67. [Regression] Release title cleaned by guessReleaseFeatArtists must not revert on subsequent Guess Case hover/mouseleave', () => {
    const originalSetTimeout = context.setTimeout;
    const originalMB = windowMock.MB;
    const queuedTimers = [];
    context.setTimeout = (cb) => {
        queuedTimers.push(cb);
    };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const inputListeners = {};
        const classes = new Set();
        let focusCalls = 0;
        let changeEventsOnMouseLeave = 0;
        let inMouseLeave = false;

        let releaseNameValue = 'POP LIFE! (feat. HATSUNE MIKU)';
        const releaseNameObs = function (v) {
            if (arguments.length > 0) {
                releaseNameValue = v;
                input.value = v;
            }
            return releaseNameValue;
        };
        releaseNameObs.peek = () => releaseNameValue;

        const input = {
            id: 'name',
            name: 'name',
            value: releaseNameValue,
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
            },
            focus: () => { focusCalls++; },
            setSelectionRange: () => {},
            addEventListener: (type, fn) => {
                (inputListeners[type] = inputListeners[type] || []).push(fn);
            },
            dispatchEvent: (ev) => {
                if (inMouseLeave && ev.type === 'change') {
                    changeEventsOnMouseLeave++;
                }
                if (ev.type === 'change') {
                    // Simulate Knockout binding syncing DOM change back to observable
                    releaseNameValue = input.value;
                }
                for (const fn of (inputListeners[ev.type] || [])) {
                    fn(ev);
                }
            },
        };

        const buttonListeners = {};
        const button = {
            dataset: {},
            title: 'Guess case',
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => input } : sel.includes('.guesscase-title') ? button : null),
            addEventListener: (type, fn) => {
                (buttonListeners[type] = buttonListeners[type] || []).push(fn);
            },
        };

        windowMock.MB = {
            _releaseEditor: {
                rootField: {
                    release: () => ({ name: releaseNameObs }),
                },
            },
        };

        // 1. Enhance Guess Case button while title still has "(feat. HATSUNE MIKU)"
        lib.enhanceReactGuessCase(button);

        // 2. Simulate native guessReleaseFeatArtists updating Knockout release.name without DOM events
        releaseNameObs('POP LIFE!');
        assert.strictEqual(input.value, 'POP LIFE!');

        // 3. Pointer briefly hovers over adjacent Guess Case button, then leaves
        // (Native/Apollo preview shows "Pop Life!" on mouseenter)
        input.value = 'Pop Life!';
        for (const fn of (buttonListeners.mouseenter || [])) {
            fn({ type: 'mouseenter', buttons: 0 });
        }
        flushTimers();

        inMouseLeave = true;
        for (const fn of (buttonListeners.mouseleave || [])) {
            fn({ type: 'mouseleave' });
        }
        inMouseLeave = false;
        flushTimers();

        this.finalInputValue = input.value;
        this.finalModelValue = releaseNameObs();
        this.hasPreviewClass = classes.has('preview');
        this.focusCalls = focusCalls;
        this.changeEventsOnMouseLeave = changeEventsOnMouseLeave;
    } finally {
        context.setTimeout = originalSetTimeout;
        windowMock.MB = originalMB;
    }
}, () => {
    assert.strictEqual(this.finalInputValue, 'POP LIFE!', 'Input value must stay cleaned after Guess Case mouseleave');
    assert.strictEqual(this.finalModelValue, 'POP LIFE!', 'Knockout release.name must not revert to pre-guessFeat title');
    assert.strictEqual(this.hasPreviewClass, false, 'Preview class must be removed on mouseleave');
    assert.strictEqual(this.focusCalls, 0, 'mouseleave must not steal focus via setInputValue');
    assert.strictEqual(this.changeEventsOnMouseLeave, 0, 'mouseleave must not dispatch change events');
});

runTestCase('68. [Regression] Release title updated via synthetic change (Apollo stopImmediatePropagation) must not revert on mouseleave', () => {
    const originalSetTimeout = context.setTimeout;
    const queuedTimers = [];
    context.setTimeout = (cb) => {
        queuedTimers.push(cb);
    };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const inputListeners = {};
        const classes = new Set();
        const input = {
            id: 'name',
            name: 'name',
            value: 'POP LIFE! (feat. HATSUNE MIKU)',
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
            },
            focus: () => {},
            setSelectionRange: () => {},
            addEventListener: (type, fn) => {
                (inputListeners[type] = inputListeners[type] || []).push(fn);
            },
            dispatchEvent: (ev) => {
                for (const fn of (inputListeners[ev.type] || [])) {
                    fn(ev);
                }
            },
        };

        const buttonListeners = {};
        const button = {
            dataset: {},
            title: 'Guess case',
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => input } : sel.includes('.guesscase-title') ? button : null),
            addEventListener: (type, fn) => {
                (buttonListeners[type] = buttonListeners[type] || []).push(fn);
            },
        };

        lib.enhanceReactGuessCase(button);

        // 1. Hover Guess Case button
        input.value = 'Pop Life! (feat. Hatsune Miku)';
        for (const fn of (buttonListeners.mouseenter || [])) {
            fn({ type: 'mouseenter', buttons: 0 });
        }
        flushTimers();

        // 2. Apollo handles click with stopImmediatePropagation (bypassing our click handler)
        // and commits the new value via synthetic input/change events
        input.value = 'POP LIFE!';
        input.dispatchEvent({ type: 'input', isTrusted: false, bubbles: true });
        input.dispatchEvent({ type: 'change', isTrusted: false, bubbles: true });

        // 3. Pointer leaves button
        for (const fn of (buttonListeners.mouseleave || [])) {
            fn({ type: 'mouseleave' });
        }
        flushTimers();

        this.finalValue = input.value;
        this.hasPreviewClass = classes.has('preview');
    } finally {
        context.setTimeout = originalSetTimeout;
    }
}, () => {
    assert.strictEqual(this.finalValue, 'POP LIFE!', 'Synthetic committed change must not be reverted on mouseleave');
    assert.strictEqual(this.hasPreviewClass, false, 'Preview class must be cleared after committed change');
});

runTestCase('69. [Regression] setInputValue must not corrupt document.activeElement via execCommand when target input cannot receive focus (e.g. Apollo hidden #artist-credit-editor)', () => {
    const originalActiveElement = domMock.activeElement;
    const originalExecCommand = domMock.execCommand;
    const originalHTMLInputElement = windowMock.HTMLInputElement;
    const originalHTMLTextAreaElement = windowMock.HTMLTextAreaElement;

    try {
        function MockHTMLInputElement() {}
        Object.defineProperty(MockHTMLInputElement.prototype, 'value', {
            get() { return this._value; },
            set(v) {
                if (!(this instanceof MockHTMLInputElement)) throw new TypeError('Illegal invocation');
                this._value = v;
            },
            configurable: true,
        });
        function MockHTMLTextAreaElement() {}
        Object.defineProperty(MockHTMLTextAreaElement.prototype, 'value', {
            get() { return this._value; },
            set(v) {
                if (!(this instanceof MockHTMLTextAreaElement)) throw new TypeError('Illegal invocation');
                this._value = v;
            },
            configurable: true,
        });
        windowMock.HTMLInputElement = MockHTMLInputElement;
        windowMock.HTMLTextAreaElement = MockHTMLTextAreaElement;

        const nameInput = new MockHTMLInputElement();
        nameInput.tagName = 'INPUT';
        nameInput._value = 'NIGHTMARE 34 & KING VIRUS ONE - WAHNSINNIGE BRÜDER | (Prod. by Folta, Animam, Pavel A. & Marcus H.)';
        nameInput.selectionStart = 19; // Caret after "NIGHTMARE 34 & KING"

        const hiddenArtistInput = new MockHTMLInputElement();
        hiddenArtistInput.tagName = 'INPUT';
        hiddenArtistInput._value = '';
        hiddenArtistInput.focus = () => {
            // Simulates display:none input: focus() silently fails, document.activeElement stays on nameInput
        };
        hiddenArtistInput.setSelectionRange = () => {};
        hiddenArtistInput.events = [];
        hiddenArtistInput.dispatchEvent = (ev) => hiddenArtistInput.events.push(ev.type);

        domMock.activeElement = nameInput;
        let execCommandCalls = 0;
        domMock.execCommand = (cmd, _showUI, val) => {
            execCommandCalls++;
            if (cmd === 'insertText' && domMock.activeElement) {
                const el = domMock.activeElement;
                const pos = el.selectionStart ?? el._value.length;
                el._value = el._value.slice(0, pos) + val + el._value.slice(pos);
                return true;
            }
            return false;
        };

        lib.setInputValue(hiddenArtistInput, 'Nightmare&Virus');

        this.nameValue = nameInput.value;
        this.hiddenArtistValue = hiddenArtistInput.value;
        this.hiddenArtistEvents = hiddenArtistInput.events;
        this.execCommandCalls = execCommandCalls;
    } finally {
        domMock.activeElement = originalActiveElement;
        domMock.execCommand = originalExecCommand;
        windowMock.HTMLInputElement = originalHTMLInputElement;
        windowMock.HTMLTextAreaElement = originalHTMLTextAreaElement;
    }
}, () => {
    assert.strictEqual(this.nameValue, 'NIGHTMARE 34 & KING VIRUS ONE - WAHNSINNIGE BRÜDER | (Prod. by Folta, Animam, Pavel A. & Marcus H.)', 'Focused name input must NOT be corrupted by hidden input sync');
    assert.strictEqual(this.hiddenArtistValue, 'Nightmare&Virus', 'Hidden input value must still be updated via native HTMLInputElement setter');
    assert.strictEqual(this.execCommandCalls, 0, 'execCommand must not run when target element did not receive focus');
    assert.deepStrictEqual(this.hiddenArtistEvents, ['input', 'change'], 'Fallback setter must dispatch input and change events');
});

runTestCase('70. [Regression] Standalone recording Guess feat. with Apollo hidden #artist-credit-editor must stay idempotent across repeated clicks', () => {
    const originalSetTimeout = context.setTimeout;
    const originalMB = windowMock.MB;
    const originalGetElementById = domMock.getElementById;
    const originalActiveElement = domMock.activeElement;
    const originalExecCommand = domMock.execCommand;
    const queuedTimers = [];
    context.setTimeout = (cb) => { queuedTimers.push(cb); };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const initialTitle = 'NIGHTMARE 34 & KING VIRUS ONE - WAHNSINNIGE BRÜDER | (Prod. by Folta, Animam, Pavel A. & Marcus H.)';
        const nameInput = {
            tagName: 'INPUT',
            name: 'edit-recording.name',
            value: initialTitle,
            focus: () => { domMock.activeElement = nameInput; },
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };
        const hiddenSingleArtistInput = {
            tagName: 'INPUT',
            id: 'ac-source-single-artist',
            value: '',
            focus: () => { /* display:none in Apollo — cannot receive focus */ },
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };

        domMock.getElementById = (id) => (id === 'ac-source-single-artist' ? hiddenSingleArtistInput : null);
        domMock.activeElement = nameInput;
        domMock.execCommand = (cmd, _showUI, val) => {
            if (cmd === 'insertText' && domMock.activeElement) {
                domMock.activeElement.value += val;
                return true;
            }
            return false;
        };

        let acWriteCount = 0;
        let currentAC = { names: [{ name: 'Nightmare&Virus', joinPhrase: '', artist: null }] };
        let currentName = initialTitle;
        const sourceEntity = {
            name: (v) => {
                if (arguments.length > 0) currentName = v;
                return currentName;
            },
            artistCredit: (v) => {
                if (v !== undefined) {
                    acWriteCount++;
                    currentAC = v;
                }
                return currentAC;
            },
        };
        windowMock.MB = {
            getSourceEntityInstance: () => sourceEntity,
        };

        const clickListeners = [];
        const button = {
            dataset: {},
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => nameInput } : null),
            addEventListener: (type, fn) => {
                if (type === 'click') clickListeners.push(fn);
            },
        };

        lib.enhanceReleaseGuessFeat(button);

        // Click "Guess feat. artists" 3 times while nameInput holds focus
        for (let i = 0; i < 3; i++) {
            for (const fn of clickListeners) fn({ type: 'click' });
            flushTimers();
        }

        this.finalTitle = nameInput.value;
        this.finalACNames = currentAC.names.map(n => n.name);
        this.acWriteCount = acWriteCount;
    } finally {
        context.setTimeout = originalSetTimeout;
        windowMock.MB = originalMB;
        domMock.getElementById = originalGetElementById;
        domMock.activeElement = originalActiveElement;
        domMock.execCommand = originalExecCommand;
    }
}, () => {
    assert.strictEqual(this.finalTitle, 'NIGHTMARE 34 & KING VIRUS ONE - WAHNSINNIGE BRÜDER | (Prod. by Folta, Animam, Pavel A. & Marcus H.)', 'Title must remain intact after 3 clicks');
    assert.deepStrictEqual(this.finalACNames, ['Nightmare&Virus'], 'Artist credits must remain unchanged after 3 clicks');
    assert.strictEqual(this.acWriteCount, 0, 'artistCredit observable must not be rewritten when unchanged');
});

runTestCase('71. [Regression] Standalone recording Guess feat. with actual feat. extraction must not corrupt focused name input when Apollo hides #artist-credit-editor', () => {
    const originalSetTimeout = context.setTimeout;
    const originalMB = windowMock.MB;
    const originalGetElementById = domMock.getElementById;
    const originalActiveElement = domMock.activeElement;
    const originalExecCommand = domMock.execCommand;
    const queuedTimers = [];
    context.setTimeout = (cb) => { queuedTimers.push(cb); };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const nameInput = {
            tagName: 'INPUT',
            name: 'edit-recording.name',
            value: 'Break The Chains (feat. Re.may)',
            focus: () => { domMock.activeElement = nameInput; },
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };
        const hiddenArtist0 = {
            tagName: 'INPUT',
            id: 'ac-source-artist-0',
            value: '',
            focus: () => { /* display:none in Apollo */ },
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };
        const hiddenArtist1 = {
            tagName: 'INPUT',
            id: 'ac-source-artist-1',
            value: '',
            focus: () => { /* display:none in Apollo */ },
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };

        domMock.getElementById = (id) => {
            if (id === 'ac-source-artist-0') return hiddenArtist0;
            if (id === 'ac-source-artist-1') return hiddenArtist1;
            return null;
        };
        domMock.activeElement = nameInput;
        domMock.execCommand = (cmd, _showUI, val) => {
            if (cmd === 'insertText' && domMock.activeElement) {
                if (domMock.activeElement === nameInput && val === 'Break The Chains') {
                    nameInput.value = val;
                    return true;
                }
                domMock.activeElement.value += val;
                return true;
            }
            return false;
        };

        let currentAC = { names: [{ name: 'DJMAX ARCHIVE', joinPhrase: '', artist: null }] };
        let currentName = nameInput.value;
        const sourceEntity = {
            name: (v) => {
                if (v !== undefined) currentName = v;
                return currentName;
            },
            artistCredit: (v) => {
                if (v !== undefined) currentAC = v;
                return currentAC;
            },
        };
        windowMock.MB = {
            getSourceEntityInstance: () => sourceEntity,
        };

        const clickListeners = [];
        const button = {
            dataset: {},
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => nameInput } : null),
            addEventListener: (type, fn) => {
                if (type === 'click') clickListeners.push(fn);
            },
        };

        lib.enhanceReleaseGuessFeat(button);
        for (const fn of clickListeners) fn({ type: 'click' });
        flushTimers();

        this.finalTitle = nameInput.value;
        this.finalAC = currentAC.names.map(n => `${n.name}${n.joinPhrase}`).join('');
        this.hidden0 = hiddenArtist0.value;
        this.hidden1 = hiddenArtist1.value;
    } finally {
        context.setTimeout = originalSetTimeout;
        windowMock.MB = originalMB;
        domMock.getElementById = originalGetElementById;
        domMock.activeElement = originalActiveElement;
        domMock.execCommand = originalExecCommand;
    }
}, () => {
    assert.strictEqual(this.finalTitle, 'Break The Chains', 'Title must be cleaned without artist names injected from hidden sync');
    assert.strictEqual(this.finalAC, 'DJMAX ARCHIVE feat. Re.may', 'Artist credit must include extracted featured artist');
    assert.strictEqual(this.hidden0, 'DJMAX ARCHIVE', 'Hidden artist 0 input must still sync');
    assert.strictEqual(this.hidden1, 'Re.may', 'Hidden artist 1 input must still sync');
});

runTestCase('72. [Regression] Standalone recording with Apollo active uses cleared/pasted Apollo riArt instead of stale native artistCredit', () => {
    const originalSetTimeout = context.setTimeout;
    const originalMB = windowMock.MB;
    const originalApollo = windowMock.__apolloEditor;
    const queuedTimers = [];
    context.setTimeout = (cb) => { queuedTimers.push(cb); };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const initialTitle = 'NIGHTMARE 34 & KING VIRUS ONE - WAHNSINNIGE BRÜDER | (Prod. by Folta, Animam, Pavel A. & Marcus H.)';
        const nameInput = {
            tagName: 'INPUT',
            name: 'edit-recording.name',
            value: initialTitle,
            focus: () => {},
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };

        let acWriteCount = 0;
        let currentAC = { names: [{ name: 'Nightmare&Virus', joinPhrase: '', artist: null }] };
        let currentName = initialTitle;
        const sourceEntity = {
            name: (v) => {
                if (v !== undefined) currentName = v;
                return currentName;
            },
            artistCredit: (v) => {
                if (v !== undefined) {
                    acWriteCount++;
                    currentAC = v;
                }
                return currentAC;
            },
        };
        windowMock.MB = {
            getSourceEntityInstance: () => sourceEntity,
        };
        windowMock.__apolloEditor = {
            apolloOn: true,
            riArt: [{
                creditedAs: '',
                name: '',
                query: 'NIGHTMARE 34 & KING VIRUS ONE',
                joinPhrase: '',
                gid: null,
                entity: null,
                committed: false,
            }],
        };

        const clickListeners = [];
        const button = {
            dataset: {},
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => nameInput } : null),
            addEventListener: (type, fn) => {
                if (type === 'click') clickListeners.push(fn);
            },
        };

        lib.enhanceReleaseGuessFeat(button);
        for (const fn of clickListeners) fn({ type: 'click' });
        flushTimers();

        this.finalTitle = nameInput.value;
        this.acWriteCount = acWriteCount;
    } finally {
        context.setTimeout = originalSetTimeout;
        windowMock.MB = originalMB;
        windowMock.__apolloEditor = originalApollo;
    }
}, () => {
    assert.strictEqual(this.finalTitle, 'WAHNSINNIGE BRÜDER (Prod. by Folta, Animam, Pavel A. & Marcus H.)', 'Artist pasted in Apollo must be stripped from title');
    assert.strictEqual(this.acWriteCount, 0, 'Unchanged Apollo AC must not overwrite native artistCredit');
});

runTestCase('73. [Regression] Standalone recording with Apollo active and feat. artist merges into Apollo artist credit without stale native artist', () => {
    const originalSetTimeout = context.setTimeout;
    const originalMB = windowMock.MB;
    const originalApollo = windowMock.__apolloEditor;
    const queuedTimers = [];
    context.setTimeout = (cb) => { queuedTimers.push(cb); };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const initialTitle = 'NIGHTMARE 34 & KING VIRUS ONE - WAHNSINNIGE BRÜDER (feat. Guest)';
        const nameInput = {
            tagName: 'INPUT',
            name: 'edit-recording.name',
            value: initialTitle,
            focus: () => {},
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };

        let currentAC = { names: [{ name: 'Nightmare&Virus', joinPhrase: '', artist: null }] };
        let currentName = initialTitle;
        const sourceEntity = {
            name: (v) => {
                if (v !== undefined) currentName = v;
                return currentName;
            },
            artistCredit: (v) => {
                if (v !== undefined) currentAC = v;
                return currentAC;
            },
        };
        windowMock.MB = {
            getSourceEntityInstance: () => sourceEntity,
        };
        windowMock.__apolloEditor = {
            apolloOn: true,
            riArt: [{
                creditedAs: '',
                name: '',
                query: 'NIGHTMARE 34 & KING VIRUS ONE',
                joinPhrase: '',
                gid: null,
                entity: null,
                committed: false,
            }],
        };

        const clickListeners = [];
        const button = {
            dataset: {},
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => nameInput } : null),
            addEventListener: (type, fn) => {
                if (type === 'click') clickListeners.push(fn);
            },
        };

        lib.enhanceReleaseGuessFeat(button);
        for (const fn of clickListeners) fn({ type: 'click' });
        flushTimers();

        this.finalTitle = nameInput.value;
        this.finalAC = currentAC.names.map(n => `${n.name}${n.joinPhrase}`).join('');
    } finally {
        context.setTimeout = originalSetTimeout;
        windowMock.MB = originalMB;
        windowMock.__apolloEditor = originalApollo;
    }
}, () => {
    assert.strictEqual(this.finalTitle, 'WAHNSINNIGE BRÜDER', 'Both artist part and feat. clause must be removed from title');
    assert.strictEqual(this.finalAC, 'NIGHTMARE 34 & KING VIRUS ONE feat. Guest', 'Merged AC must use Apollo artist instead of stale native Nightmare&Virus');
});

runTestCase('74. [Regression] Standalone recording ignores Apollo riArt when apolloOn is false', () => {
    const originalSetTimeout = context.setTimeout;
    const originalMB = windowMock.MB;
    const originalApollo = windowMock.__apolloEditor;
    const queuedTimers = [];
    context.setTimeout = (cb) => { queuedTimers.push(cb); };
    const flushTimers = () => {
        while (queuedTimers.length) {
            const cb = queuedTimers.shift();
            cb();
        }
    };

    try {
        const initialTitle = 'Native Artist - Song Title';
        const nameInput = {
            tagName: 'INPUT',
            name: 'edit-recording.name',
            value: initialTitle,
            focus: () => {},
            setSelectionRange: () => {},
            dispatchEvent: () => {},
        };

        let currentAC = { names: [{ name: 'Native Artist', joinPhrase: '', artist: null }] };
        let currentName = initialTitle;
        const sourceEntity = {
            name: (v) => {
                if (v !== undefined) currentName = v;
                return currentName;
            },
            artistCredit: (v) => {
                if (v !== undefined) currentAC = v;
                return currentAC;
            },
        };
        windowMock.MB = {
            getSourceEntityInstance: () => sourceEntity,
        };
        windowMock.__apolloEditor = {
            apolloOn: false,
            riArt: [{
                creditedAs: 'Stale Apollo Artist',
                name: '',
                query: '',
                joinPhrase: '',
                gid: null,
                entity: null,
                committed: false,
            }],
        };

        const clickListeners = [];
        const button = {
            dataset: {},
            closest: (sel) => (sel === '.row, td' ? { querySelector: () => nameInput } : null),
            addEventListener: (type, fn) => {
                if (type === 'click') clickListeners.push(fn);
            },
        };

        lib.enhanceReleaseGuessFeat(button);
        for (const fn of clickListeners) fn({ type: 'click' });
        flushTimers();

        this.finalTitle = nameInput.value;
    } finally {
        context.setTimeout = originalSetTimeout;
        windowMock.MB = originalMB;
        windowMock.__apolloEditor = originalApollo;
    }
}, () => {
    assert.strictEqual(this.finalTitle, 'Song Title', 'Native artist credit must be used when Apollo is disabled');
});

if (!isVerbose) process.stdout.write('\n\n');
if (failedTestsCount === 0) {
    console.log(`${green('✓')} Test Suite Complete: ${passedTestsCount} passed, 0 failed.`);
} else {
    console.log(`${red('❌')} Test Suite Complete: ${passedTestsCount} passed, ${failedTestsCount} failed.`);
    process.exit(1);
}