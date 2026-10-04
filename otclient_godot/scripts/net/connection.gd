class_name Connection
extends RefCounted
## Non-blocking TCP connection with Tibia 14.05+ framing (OTClient Protocol):
##
##   u16  size      number of 8-byte blocks after the sequence field
##   u32  sequence  client: packet counter; server: counter | bit31 = deflated
##   [XTEA encrypted when enabled]
##     u8   padding  number of trailing padding bytes
##     ...  payload  (raw deflate when the compression bit is set)
##     ...  padding
##
## Call poll() every frame; received payloads are emitted through `packet`.

signal connected
signal disconnected(reason: String)
signal packet(data: PackedByteArray)

enum State { DISCONNECTED, CONNECTING, CONNECTED }

const CONNECT_TIMEOUT_MS := 10000

var state := State.DISCONNECTED
var xtea_key := PackedInt64Array()
var xtea_enabled := false
var _tcp := StreamPeerTCP.new()
var _recv := PackedByteArray()
var _send_sequence := 0
var _connect_started := 0
var _host := ""


func connect_to(host: String, port: int) -> void:
	disconnect_from("")
	_host = host
	_recv.clear()
	_send_sequence = 0
	xtea_enabled = false
	var err := _tcp.connect_to_host(host, port)
	if err != OK:
		disconnected.emit("Cannot connect to %s:%d (error %d)" % [host, port, err])
		return
	_tcp.set_no_delay(true)
	state = State.CONNECTING
	_connect_started = Time.get_ticks_msec()


func disconnect_from(reason: String = "") -> void:
	var was_connected := state != State.DISCONNECTED
	_tcp.disconnect_from_host()
	state = State.DISCONNECTED
	if was_connected:
		disconnected.emit(reason)


func is_connected_to_host() -> bool:
	return state == State.CONNECTED


func poll() -> void:
	if state == State.DISCONNECTED:
		return
	_tcp.poll()
	var status := _tcp.get_status()
	match status:
		StreamPeerTCP.STATUS_CONNECTING:
			if Time.get_ticks_msec() - _connect_started > CONNECT_TIMEOUT_MS:
				disconnect_from("Connection timed out")
			return
		StreamPeerTCP.STATUS_CONNECTED:
			if state == State.CONNECTING:
				state = State.CONNECTED
				connected.emit()
		StreamPeerTCP.STATUS_ERROR:
			disconnect_from("Connection error")
			return
		StreamPeerTCP.STATUS_NONE:
			disconnect_from("Connection closed by server")
			return
	var available := _tcp.get_available_bytes()
	if available > 0:
		var res := _tcp.get_partial_data(available)
		if res[0] == OK:
			_recv.append_array(res[1])
	_process_received()


func _process_received() -> void:
	while state == State.CONNECTED and _recv.size() >= 2:
		var total := 2 + _recv.decode_u16(0) * 8 + 4
		if _recv.size() < total:
			return
		var frame := _recv.slice(2, total)
		_recv = _recv.slice(total)
		var payloads := unframe_packet(frame, xtea_key, xtea_enabled)
		if payloads.is_empty():
			push_warning("Connection: dropped malformed packet (%d bytes)" % frame.size())
			continue
		packet.emit(payloads[0])


## Sends bytes as-is (used for the world-name prelude).
func send_raw(data: PackedByteArray) -> void:
	if state == State.CONNECTED:
		_tcp.put_data(data)


func send(body: PackedByteArray) -> void:
	if state != State.CONNECTED:
		return
	var key := xtea_key if xtea_enabled else PackedInt64Array()
	_tcp.put_data(frame_packet(body, key, _send_sequence))
	_send_sequence = (_send_sequence + 1) & 0x7FFFFFFF


static func frame_packet(body: PackedByteArray, key: PackedInt64Array, sequence: int) -> PackedByteArray:
	var padding := 8 - (body.size() % 8) - 1
	var inner := PackedByteArray([padding])
	inner.append_array(body)
	for i in padding:
		inner.append(0x33)
	if key.size() == 4:
		Xtea.encrypt(inner, key)
	var out := PackedByteArray()
	out.resize(6)
	out.encode_u16(0, inner.size() / 8)
	out.encode_u32(2, sequence & 0xFFFFFFFF)
	out.append_array(inner)
	return out


## `frame` is everything after the u16 size field. Returns [payload] or [] on error.
static func unframe_packet(frame: PackedByteArray, key: PackedInt64Array, encrypted: bool) -> Array:
	if frame.size() < 5:
		return []
	var sequence := frame.decode_u32(0)
	var compressed := (sequence & 0x80000000) != 0
	var inner := frame.slice(4)
	if encrypted:
		if key.size() != 4 or not Xtea.decrypt(inner, key):
			return []
	var padding := inner[0]
	var end := inner.size() - padding
	if end < 1:
		return []
	var payload := inner.slice(1, end)
	if compressed:
		payload = Inflate.decompress(payload)
		if payload.is_empty():
			return []
	return [payload]
