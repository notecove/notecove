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
 *   destroy(sessionId: number): void
 */

#import <Foundation/Foundation.h>
#import <MultipeerConnectivity/MultipeerConnectivity.h>
#include <node_api.h>
#include <vector>

// ----------------------------------------------------------------------------
// Obj-C delegate object
// ----------------------------------------------------------------------------

@interface MPCBridge : NSObject <MCSessionDelegate,
                                  MCNearbyServiceAdvertiserDelegate,
                                  MCNearbyServiceBrowserDelegate>

@property (nonatomic, strong) MCPeerID          *localPeer;
@property (nonatomic, strong) MCSession          *session;
@property (nonatomic, strong) MCNearbyServiceAdvertiser *advertiser;
@property (nonatomic, strong) MCNearbyServiceBrowser    *browser;

// Callbacks (stored as NAPI references, called on libuv thread pool)
@property (atomic, assign) napi_env     env;
@property (atomic, assign) napi_ref     onPeerFound;
@property (atomic, assign) napi_ref     onPeerLost;
@property (atomic, assign) napi_ref     onConnected;
@property (atomic, assign) napi_ref     onDisconnected;
@property (atomic, assign) napi_ref     onDataReceived;
@property (nonatomic, strong) NSString  *serviceType;

- (instancetype)initWithDisplayName:(NSString *)name serviceType:(NSString *)svc env:(napi_env)env;
- (void)startAdvertising;
- (void)startBrowsing;
- (void)stopAll;
- (void)sendData:(NSData *)data toPeer:(MCPeerID *)peer;
- (nullable MCPeerID *)peerForId:(NSString *)peerId;

@end

static NSString *const kServiceType = @"notecove-sync";

@implementation MPCBridge {
    NSMutableDictionary<NSString *, MCPeerID *> *_peerMap;
}

- (instancetype)initWithDisplayName:(NSString *)name serviceType:(NSString *)svc env:(napi_env)e {
    self = [super init];
    if (self) {
        _localPeer = [[MCPeerID alloc] initWithDisplayName:name];
        _serviceType = svc;
        _env = e;
        _peerMap = [NSMutableDictionary dictionary];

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
    _browser = nil;
}

- (void)sendData:(NSData *)data toPeer:(MCPeerID *)peer {
    NSError *err = nil;
    [_session sendData:data toPeers:@[peer] withMode:MCSessionSendDataReliable error:&err];
    if (err) {
        NSLog(@"[MPCBridge] sendData error: %@", err);
    }
}

- (nullable MCPeerID *)peerForId:(NSString *)peerId {
    @synchronized(_peerMap) {
        return _peerMap[peerId];
    }
}

// ---- Helpers for firing JS callbacks ----------------------------------------

static void fireCallback(napi_env env, napi_ref ref, int argc, napi_value *argv) {
    napi_value cb;
    if (napi_get_reference_value(env, ref, &cb) != napi_ok) return;
    napi_value global;
    napi_get_global(env, &global);
    napi_call_function(env, global, cb, argc, argv, nullptr);
}

// ---- MCSessionDelegate ------------------------------------------------------

- (void)session:(MCSession *)session peer:(MCPeerID *)peerID
    didChangeState:(MCSessionState)state {
    NSString *pid = peerID.displayName;
    @synchronized(_peerMap) { _peerMap[pid] = peerID; }

    if (state == MCSessionStateConnected && _onConnected) {
        napi_value str;
        napi_create_string_utf8(_env, pid.UTF8String, NAPI_AUTO_LENGTH, &str);
        fireCallback(_env, _onConnected, 1, &str);
    } else if (state == MCSessionStateNotConnected && _onDisconnected) {
        napi_value str;
        napi_create_string_utf8(_env, pid.UTF8String, NAPI_AUTO_LENGTH, &str);
        fireCallback(_env, _onDisconnected, 1, &str);
    }
}

- (void)session:(MCSession *)session didReceiveData:(NSData *)data
       fromPeer:(MCPeerID *)peerID {
    if (!_onDataReceived) return;
    napi_value args[2];
    napi_create_string_utf8(_env, peerID.displayName.UTF8String, NAPI_AUTO_LENGTH, &args[0]);
    void *buf;
    napi_create_buffer_copy(_env, data.length, data.bytes, &buf, &args[1]);
    fireCallback(_env, _onDataReceived, 2, args);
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
    @synchronized(_peerMap) { _peerMap[peerID.displayName] = peerID; }
    invitationHandler(YES, _session);  // Auto-accept at transport layer; protocol handles trust
    if (_onPeerFound) {
        napi_value str;
        napi_create_string_utf8(_env, peerID.displayName.UTF8String, NAPI_AUTO_LENGTH, &str);
        fireCallback(_env, _onPeerFound, 1, &str);
    }
}

- (void)advertiser:(MCNearbyServiceAdvertiser *)advertiser
    didNotStartAdvertisingPeer:(NSError *)error {
    NSLog(@"[MPCBridge] Failed to advertise: %@", error);
}

// ---- MCNearbyServiceBrowserDelegate -----------------------------------------

- (void)browser:(MCNearbyServiceBrowser *)browser foundPeer:(MCPeerID *)peerID
    withDiscoveryInfo:(NSDictionary<NSString *, NSString *> *)info {
    @synchronized(_peerMap) {
        if (_peerMap[peerID.displayName]) return;  // Already know this peer
        _peerMap[peerID.displayName] = peerID;
    }
    [browser invitePeer:peerID toSession:_session withContext:nil timeout:30];
    if (_onPeerFound) {
        napi_value str;
        napi_create_string_utf8(_env, peerID.displayName.UTF8String, NAPI_AUTO_LENGTH, &str);
        fireCallback(_env, _onPeerFound, 1, &str);
    }
}

- (void)browser:(MCNearbyServiceBrowser *)browser lostPeer:(MCPeerID *)peerID {
    if (_onPeerLost) {
        napi_value str;
        napi_create_string_utf8(_env, peerID.displayName.UTF8String, NAPI_AUTO_LENGTH, &str);
        fireCallback(_env, _onPeerLost, 1, &str);
    }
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
                                                   serviceType:kServiceType
                                                           env:env];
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
    if (!bridge) return nullptr;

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
    if (!bridge) return nullptr;

    auto getCallback = [&](const char *name) -> napi_ref {
        napi_value fn;
        napi_get_named_property(env, args[1], name, &fn);
        napi_valuetype type;
        napi_typeof(env, fn, &type);
        if (type != napi_function) return nullptr;
        napi_ref ref;
        napi_create_reference(env, fn, 1, &ref);
        return ref;
    };

    bridge.onPeerFound     = getCallback("onPeerFound");
    bridge.onPeerLost      = getCallback("onPeerLost");
    bridge.onConnected     = getCallback("onConnected");
    bridge.onDisconnected  = getCallback("onDisconnected");
    bridge.onDataReceived  = getCallback("onDataReceived");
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
    reg("setCallbacks",     NSetCallbacks);
    reg("destroy",          NDestroy);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
