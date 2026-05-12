/**
 * mpc_addon.mm
 * N-API wrapper for Apple MultipeerConnectivity (macOS).
 *
 * Exposed to Node.js:
 *   create(displayName: string): number       → sessionId
 *   startAdvertising(sessionId: number): void
 *   startBrowsing(sessionId: number): void
 *   stopAll(sessionId: number): void
 *   sendData(sessionId: number, peerId: string, data: Buffer): void
 *   setCallbacks(sessionId: number, callbacks: object): void
 *     callbacks: { onPeerFound, onPeerLost, onConnected, onDisconnected, onDataReceived }
 *   invitePeer(sessionId: number, peerId: string): void
 *   destroy(sessionId: number): void
 *
 * Thread-safety: MPC delegate callbacks fire on background threads.
 * We use napi_threadsafe_function so that JS callbacks are always
 * dispatched onto the Node.js event loop thread.
 */

#import <Foundation/Foundation.h>
#import <MultipeerConnectivity/MultipeerConnectivity.h>
#include <node_api.h>
#include <vector>
#include <cstring>

// ----------------------------------------------------------------------------
// Data passed through the threadsafe-function queue
// ----------------------------------------------------------------------------

struct StringEvent {
    char *str;     // heap-allocated; freed by call_js_cb
};

struct DataEvent {
    char   *peerId;  // heap-allocated
    uint8_t *bytes;  // heap-allocated
    size_t  length;
};

// call_js_cb for single-string events (peerId)
static void CallJsString(napi_env env, napi_value js_cb, void * /*ctx*/, void *data) {
    auto *ev = static_cast<StringEvent *>(data);
    if (env && js_cb) {
        napi_value str;
        napi_create_string_utf8(env, ev->str, NAPI_AUTO_LENGTH, &str);
        napi_value global;
        napi_get_global(env, &global);
        napi_call_function(env, global, js_cb, 1, &str, nullptr);
    }
    free(ev->str);
    delete ev;
}

// call_js_cb for data events (peerId + buffer)
static void CallJsData(napi_env env, napi_value js_cb, void * /*ctx*/, void *data) {
    auto *ev = static_cast<DataEvent *>(data);
    if (env && js_cb) {
        napi_value args[2];
        napi_create_string_utf8(env, ev->peerId, NAPI_AUTO_LENGTH, &args[0]);
        void *buf;
        napi_create_buffer_copy(env, ev->length, ev->bytes, &buf, &args[1]);
        napi_value global;
        napi_get_global(env, &global);
        napi_call_function(env, global, js_cb, 2, args, nullptr);
    }
    free(ev->peerId);
    free(ev->bytes);
    delete ev;
}

static void FireString(napi_threadsafe_function tsfn, NSString *str) {
    if (!tsfn) return;
    auto *ev = new StringEvent{strdup(str.UTF8String)};
    napi_call_threadsafe_function(tsfn, ev, napi_tsfn_nonblocking);
}

static void FireData(napi_threadsafe_function tsfn, NSString *peerId, NSData *data) {
    if (!tsfn) return;
    auto *ev = new DataEvent{
        strdup(peerId.UTF8String),
        static_cast<uint8_t *>(malloc(data.length)),
        data.length,
    };
    memcpy(ev->bytes, data.bytes, data.length);
    napi_call_threadsafe_function(tsfn, ev, napi_tsfn_nonblocking);
}

// Helper: create a named TSFN from a JS function value.
static napi_threadsafe_function MakeTSFN(napi_env env, napi_value fn,
                                          const char *name,
                                          napi_threadsafe_function_call_js call_js) {
    napi_value resourceName;
    napi_create_string_utf8(env, name, NAPI_AUTO_LENGTH, &resourceName);
    napi_threadsafe_function tsfn = nullptr;
    napi_create_threadsafe_function(env, fn, nullptr, resourceName,
                                    0,  // unlimited queue
                                    1,  // initial_thread_count
                                    nullptr, nullptr, nullptr,
                                    call_js, &tsfn);
    return tsfn;
}

static void ReleaseTSFN(napi_threadsafe_function &tsfn) {
    if (tsfn) {
        napi_release_threadsafe_function(tsfn, napi_tsfn_release);
        tsfn = nullptr;
    }
}

// ----------------------------------------------------------------------------
// Obj-C delegate object
// ----------------------------------------------------------------------------

@interface MPCBridge : NSObject <MCSessionDelegate,
                                  MCNearbyServiceAdvertiserDelegate,
                                  MCNearbyServiceBrowserDelegate>

@property (nonatomic, strong) MCPeerID                  *localPeer;
@property (nonatomic, strong) MCSession                  *session;
@property (nonatomic, strong) MCNearbyServiceAdvertiser  *advertiser;
@property (nonatomic, strong) MCNearbyServiceBrowser     *browser;
@property (nonatomic, strong) NSString                   *serviceType;

@property (atomic, assign) napi_threadsafe_function tsfnPeerFound;
@property (atomic, assign) napi_threadsafe_function tsfnPeerLost;
@property (atomic, assign) napi_threadsafe_function tsfnConnected;
@property (atomic, assign) napi_threadsafe_function tsfnDisconnected;
@property (atomic, assign) napi_threadsafe_function tsfnDataReceived;

- (instancetype)initWithDisplayName:(NSString *)name serviceType:(NSString *)svc;
- (void)startAdvertising;
- (void)startBrowsing;
- (void)stopAll;
- (void)sendData:(NSData *)data toPeer:(MCPeerID *)peer;
- (void)invitePeer:(NSString *)peerId;
- (nullable MCPeerID *)peerForId:(NSString *)peerId;

@end

static NSString *const kServiceType = @"notecove-sync";

@implementation MPCBridge {
    NSMutableDictionary<NSString *, MCPeerID *> *_peerMap;
}

- (instancetype)initWithDisplayName:(NSString *)name serviceType:(NSString *)svc {
    self = [super init];
    if (self) {
        _localPeer  = [[MCPeerID alloc] initWithDisplayName:name];
        _serviceType = svc;
        _peerMap    = [NSMutableDictionary dictionary];

        MCSession *sess = [[MCSession alloc] initWithPeer:_localPeer
                                         securityIdentity:nil
                                     encryptionPreference:MCEncryptionRequired];
        sess.delegate = self;
        _session = sess;
    }
    return self;
}

- (void)startAdvertising {
    _advertiser = [[MCNearbyServiceAdvertiser alloc] initWithPeer:_localPeer
                                                    discoveryInfo:nil
                                                      serviceType:_serviceType];
    _advertiser.delegate = self;
    [_advertiser startAdvertisingPeer];
}

- (void)startBrowsing {
    _browser = [[MCNearbyServiceBrowser alloc] initWithPeer:_localPeer serviceType:_serviceType];
    _browser.delegate = self;
    [_browser startBrowsingForPeers];
}

- (void)stopAll {
    [_advertiser stopAdvertisingPeer];
    [_browser stopBrowsingForPeers];
    [_session disconnect];
    _advertiser = nil;
    _browser    = nil;

    ReleaseTSFN(_tsfnPeerFound);
    ReleaseTSFN(_tsfnPeerLost);
    ReleaseTSFN(_tsfnConnected);
    ReleaseTSFN(_tsfnDisconnected);
    ReleaseTSFN(_tsfnDataReceived);
}

- (void)sendData:(NSData *)data toPeer:(MCPeerID *)peer {
    NSError *err = nil;
    [_session sendData:data toPeers:@[peer] withMode:MCSessionSendDataReliable error:&err];
    if (err) {
        NSLog(@"[MPCBridge] sendData error: %@", err);
    }
}

- (void)invitePeer:(NSString *)peerId {
    MCPeerID *peer = [self peerForId:peerId];
    if (!peer || !_browser) return;
    [_browser invitePeer:peer toSession:_session withContext:nil timeout:30];
}

- (nullable MCPeerID *)peerForId:(NSString *)peerId {
    @synchronized(_peerMap) {
        return _peerMap[peerId];
    }
}

// ---- MCSessionDelegate ------------------------------------------------------

- (void)session:(MCSession *)session peer:(MCPeerID *)peerID
    didChangeState:(MCSessionState)state {
    NSString *pid = peerID.displayName;
    NSString *stateStr = (state == MCSessionStateConnected) ? @"connected"
                       : (state == MCSessionStateConnecting) ? @"connecting"
                       : @"notConnected";
    NSLog(@"[MPC] didChangeState: peer=%@ state=%@", pid, stateStr);
    @synchronized(_peerMap) { _peerMap[pid] = peerID; }

    if (state == MCSessionStateConnected) {
        NSLog(@"[MPC] firing onConnected TSFN for %@", pid);
        FireString(_tsfnConnected, pid);
    } else if (state == MCSessionStateNotConnected) {
        FireString(_tsfnDisconnected, pid);
    }
}

- (void)session:(MCSession *)session didReceiveData:(NSData *)data
       fromPeer:(MCPeerID *)peerID {
    FireData(_tsfnDataReceived, peerID.displayName, data);
}

- (void)session:(MCSession *)session didReceiveStream:(NSInputStream *)stream
       withName:(NSString *)streamName fromPeer:(MCPeerID *)peerID {}
- (void)session:(MCSession *)session didStartReceivingResourceWithName:(NSString *)resourceName
       fromPeer:(MCPeerID *)peerID withProgress:(NSProgress *)progress {}
- (void)session:(MCSession *)session didFinishReceivingResourceWithName:(NSString *)resourceName
       fromPeer:(MCPeerID *)peerID atURL:(NSURL *)localURL withError:(NSError *)error {}

// ---- MCNearbyServiceAdvertiserDelegate --------------------------------------

- (void)advertiser:(MCNearbyServiceAdvertiser *)advertiser
    didReceiveInvitationFromPeer:(MCPeerID *)peerID
                     withContext:(NSData *)context
               invitationHandler:(void (^)(BOOL, MCSession *))invitationHandler {
    NSLog(@"[MPC] advertiser didReceiveInvitation from %@, accepting", peerID.displayName);
    @synchronized(_peerMap) { _peerMap[peerID.displayName] = peerID; }
    invitationHandler(YES, _session);  // Auto-accept at transport layer; protocol handles trust
    FireString(_tsfnPeerFound, peerID.displayName);
}

- (void)advertiser:(MCNearbyServiceAdvertiser *)advertiser
    didNotStartAdvertisingPeer:(NSError *)error {
    NSLog(@"[MPCBridge] Failed to advertise: %@", error);
}

// ---- MCNearbyServiceBrowserDelegate -----------------------------------------

- (void)browser:(MCNearbyServiceBrowser *)browser foundPeer:(MCPeerID *)peerID
    withDiscoveryInfo:(NSDictionary<NSString *, NSString *> *)info {
    NSLog(@"[MPC] browser foundPeer: %@", peerID.displayName);
    @synchronized(_peerMap) {
        if (_peerMap[peerID.displayName]) return;  // Already know this peer
        _peerMap[peerID.displayName] = peerID;
    }
    FireString(_tsfnPeerFound, peerID.displayName);
}

- (void)browser:(MCNearbyServiceBrowser *)browser lostPeer:(MCPeerID *)peerID {
    @synchronized(_peerMap) { [_peerMap removeObjectForKey:peerID.displayName]; }
    FireString(_tsfnPeerLost, peerID.displayName);
}

- (void)browser:(MCNearbyServiceBrowser *)browser didNotStartBrowsingForPeers:(NSError *)error {
    NSLog(@"[MPCBridge] Failed to browse: %@", error);
}

@end

// ----------------------------------------------------------------------------
// N-API module
// ----------------------------------------------------------------------------

static std::vector<MPCBridge *> gSessions;
static int gNextId = 0;

static napi_value NCreate(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    char name[256];
    size_t nameLen;
    napi_get_value_string_utf8(env, args[0], name, sizeof(name), &nameLen);

    MPCBridge *bridge = [[MPCBridge alloc] initWithDisplayName:[NSString stringWithUTF8String:name]
                                                   serviceType:kServiceType];
    int sessionId = gNextId++;
    if ((int)gSessions.size() <= sessionId) gSessions.resize(sessionId + 1);
    gSessions[sessionId] = bridge;

    napi_value result;
    napi_create_int32(env, sessionId, &result);
    return result;
}

static MPCBridge *getSession(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
    int32_t sid;
    napi_get_value_int32(env, args[0], &sid);
    return (sid >= 0 && sid < (int)gSessions.size()) ? gSessions[sid] : nil;
}

static napi_value NStartAdvertising(napi_env env, napi_callback_info info) {
    if (MPCBridge *b = getSession(env, info)) [b startAdvertising];
    return nullptr;
}

static napi_value NStartBrowsing(napi_env env, napi_callback_info info) {
    if (MPCBridge *b = getSession(env, info)) [b startBrowsing];
    return nullptr;
}

static napi_value NStopAll(napi_env env, napi_callback_info info) {
    if (MPCBridge *b = getSession(env, info)) [b stopAll];
    return nullptr;
}

static napi_value NSendData(napi_env env, napi_callback_info info) {
    size_t argc = 3;
    napi_value args[3];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    int32_t sid;
    napi_get_value_int32(env, args[0], &sid);
    MPCBridge *bridge = (sid >= 0 && sid < (int)gSessions.size()) ? gSessions[sid] : nil;
    if (!bridge) { napi_throw_error(env, nullptr, "MPC: invalid session id"); return nullptr; }

    char peerId[256];
    size_t peerLen;
    napi_get_value_string_utf8(env, args[1], peerId, sizeof(peerId), &peerLen);

    void *dataBuf;
    size_t dataLen;
    napi_get_buffer_info(env, args[2], &dataBuf, &dataLen);

    MCPeerID *peer = [bridge peerForId:[NSString stringWithUTF8String:peerId]];
    if (peer) {
        NSData *data = [NSData dataWithBytes:dataBuf length:dataLen];
        [bridge sendData:data toPeer:peer];
    }
    return nullptr;
}

static napi_value NSetCallbacks(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    int32_t sid;
    napi_get_value_int32(env, args[0], &sid);
    MPCBridge *bridge = (sid >= 0 && sid < (int)gSessions.size()) ? gSessions[sid] : nil;
    if (!bridge) { napi_throw_error(env, nullptr, "MPC: invalid session id"); return nullptr; }

    auto makeStringTSFN = [&](const char *prop, const char *resName) -> napi_threadsafe_function {
        napi_value fn;
        napi_get_named_property(env, args[1], prop, &fn);
        napi_valuetype type;
        napi_typeof(env, fn, &type);
        if (type != napi_function) return nullptr;
        return MakeTSFN(env, fn, resName, CallJsString);
    };

    auto makeDataTSFN = [&](const char *prop, const char *resName) -> napi_threadsafe_function {
        napi_value fn;
        napi_get_named_property(env, args[1], prop, &fn);
        napi_valuetype type;
        napi_typeof(env, fn, &type);
        if (type != napi_function) return nullptr;
        return MakeTSFN(env, fn, resName, CallJsData);
    };

    bridge.tsfnPeerFound    = makeStringTSFN("onPeerFound",    "mpc:onPeerFound");
    bridge.tsfnPeerLost     = makeStringTSFN("onPeerLost",     "mpc:onPeerLost");
    bridge.tsfnConnected    = makeStringTSFN("onConnected",    "mpc:onConnected");
    bridge.tsfnDisconnected = makeStringTSFN("onDisconnected", "mpc:onDisconnected");
    bridge.tsfnDataReceived = makeDataTSFN  ("onDataReceived", "mpc:onDataReceived");

    return nullptr;
}

static napi_value NInvitePeer(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

    int32_t sid;
    napi_get_value_int32(env, args[0], &sid);
    MPCBridge *bridge = (sid >= 0 && sid < (int)gSessions.size()) ? gSessions[sid] : nil;
    if (!bridge) { napi_throw_error(env, nullptr, "MPC: invalid session id"); return nullptr; }

    char peerId[256];
    size_t peerLen;
    napi_get_value_string_utf8(env, args[1], peerId, sizeof(peerId), &peerLen);

    [bridge invitePeer:[NSString stringWithUTF8String:peerId]];
    return nullptr;
}

static napi_value NDestroy(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value args[1];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
    int32_t sid;
    napi_get_value_int32(env, args[0], &sid);
    if (sid >= 0 && sid < (int)gSessions.size()) {
        [gSessions[sid] stopAll];
        gSessions[sid] = nil;
    }
    return nullptr;
}

static napi_value Init(napi_env env, napi_value exports) {
    auto reg = [&](const char *name, napi_callback cb) {
        napi_value fn;
        napi_create_function(env, name, NAPI_AUTO_LENGTH, cb, nullptr, &fn);
        napi_set_named_property(env, exports, name, fn);
    };

    reg("create",           NCreate);
    reg("startAdvertising", NStartAdvertising);
    reg("startBrowsing",    NStartBrowsing);
    reg("stopAll",          NStopAll);
    reg("sendData",         NSendData);
    reg("invitePeer",       NInvitePeer);
    reg("setCallbacks",     NSetCallbacks);
    reg("destroy",          NDestroy);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
