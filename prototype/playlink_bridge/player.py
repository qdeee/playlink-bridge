"""A scripted Knowledge is Power player: joins the lobby and sets up a profile.

The join sequence mirrors what the official app does:

  console: InterfaceVersionMessage, SessionStateMessage
  player:  ClientRequestPlayerIDMessage
  console: AssignPlayerIDAndSlotMessage, ResourceRequirementsMessage,
           ClientQuizCommandMessage (action 31), avatar availability list
  player:  AllResourcesReceivedMessage, ClientRequestAvatarStatusMessage,
           DeviceInfoMessage
  player:  ClientRequestAvatarMessage
  console: ServerAvatarRequestResponseMessage
  player:  (optional photo transfer), ClientPlayerProfileMessage
"""

import logging
import uuid

from . import wire
from .connection import Connection

log = logging.getLogger("playlink.player")

ACTION_SETUP_PROFILE = 31
IMAGE_TYPE_PORTRAIT = 2


class Player:
    def __init__(self, host, uid, name, *, avatar=None, photo=None, **connection_args):
        self.uid = uid
        self.name = name
        self.wanted_avatar = avatar
        self.photo = photo

        self.player_id = None
        self.slot_id = None
        self.avatar = None
        self.avatars = {}            # avatar id -> available
        self.in_lobby = False

        self._avatar_request = None
        self._device_info_sent = False
        self._next_transfer = 1
        self.connection = Connection(host, uid, on_message=self._on_message,
                                     on_connected=self._on_connected, **connection_args)

    async def start(self):
        await self.connection.start()

    async def close(self):
        await self.connection.close()

    def send(self, type_string, **fields):
        self.connection.send_json(type_string, fields)

    # --- protocol ----------------------------------------------------------

    def _on_connected(self):
        self.send("ClientRequestPlayerIDMessage", UID=self.uid)

    def _on_message(self, message):
        if isinstance(message, wire.BinaryMessage):
            return
        handler = getattr(self, "_on_" + message.type.rsplit(".", 1)[-1], None)
        if handler:
            handler(message.fields)

    def _on_AssignPlayerIDAndSlotMessage(self, f):
        self.player_id = f.get("PlayerID")
        self.slot_id = f.get("SlotID")
        log.info("assigned player id %s, slot %s (%s)", self.player_id, self.slot_id, f.get("DisplayName"))
        if f.get("UDPPortOffset"):
            log.warning("console asked for UDP port offset %s, which is not handled yet", f["UDPPortOffset"])

    def _on_ResourceRequirementsMessage(self, f):
        # The app confirms by echoing the list of resources it now holds.
        self.send("AllResourcesReceivedMessage", Requirements=f.get("Requirements", []))

    def _on_ClientQuizCommandMessage(self, f):
        if f.get("action") == ACTION_SETUP_PROFILE and not self._device_info_sent:
            self._device_info_sent = True
            self.send("KnowledgeIsPower.ClientRequestAvatarStatusMessage")
            self.send("DeviceInfoMessage", Response=10, DeviceSize=2, DeviceOS=2,
                      DeviceModel="iPhone16,1", DeviceType="Handheld", DeviceUID=self.uid,
                      DeviceOperatingSystem="iOS 26.7.3")

    def _on_ServerAvatarStatusMessage(self, f):
        self.avatars[f["AvatarID"]] = f["Available"]
        if self.avatar is None and self._avatar_request is None and self._device_info_sent:
            self._request_avatar()

    def _request_avatar(self):
        free = [a for a, ok in self.avatars.items() if ok]
        if not free:
            return
        choice = self.wanted_avatar if self.wanted_avatar in free else free[0]
        if self.wanted_avatar and choice != self.wanted_avatar:
            log.warning("avatar %s is not available, taking %s (free: %s)",
                        self.wanted_avatar, choice, ", ".join(free))
        self._avatar_request = (str(uuid.uuid4()), choice)
        self.send("KnowledgeIsPower.ClientRequestAvatarMessage",
                  RequestID=self._avatar_request[0], AvatarID=choice, Request=True)

    def _on_ServerAvatarRequestResponseMessage(self, f):
        if not self._avatar_request or f.get("RequestID") != self._avatar_request[0]:
            return
        self._avatar_request = None
        if not f.get("Available"):
            self.avatars[f["AvatarID"]] = False
            self._request_avatar()
            return
        self.avatar = f["AvatarID"]
        self._send_profile()

    def _send_profile(self):
        if self.photo:
            transfer_id = self._next_transfer
            self._next_transfer += 1
            self.send("ClientImageResourceContentTransferMessage", TransferID=transfer_id,
                      ImageGUID=str(uuid.uuid4()), ImgType=IMAGE_TYPE_PORTRAIT)
            self.connection.send_binary(transfer_id, self.photo)
        self.send("ClientPlayerProfileMessage", playerName=self.name,
                  uppercasePlayerName=self.name.upper(), deviceCultureName="en-US",
                  playerCardId=self.avatar)
        self.in_lobby = True
        log.info("profile sent: %s as %s", self.name, self.avatar)
