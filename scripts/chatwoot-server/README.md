# Android conversation cards: server sender patch

`conversation-cards.patch` targets Chatwoot commit `c9204f1e8481c1b4268f26751048e1e8c897b675`. From a clean checkout at that commit:

```sh
git apply --check /path/to/conversation-cards.patch
git apply /path/to/conversation-cards.patch
ruby /path/to/contract_test.rb app/services/notification/push_notification_service.rb
```

The test loads the patched sender and supplies fake Rails and domain objects. It makes no network requests. Ruby 3.4 is sufficient. If Ruby is unavailable locally, mount the checkout and this directory read-only in a Ruby container and run the same command with `--network none`.

To also check the direct FCM request serialization, download and unpack the pinned `fcm` gem version `1.0.8` into a scratch directory. Pass its `lib/fcm.rb` as the second argument:

```sh
ruby /path/to/contract_test.rb app/services/notification/push_notification_service.rb /path/to/fcm-1.0.8/lib/fcm.rb
```

This optional check loads the real gem and replaces its HTTP transport and token with fakes; it does not contact FCM.

The patch defaults off. Set `CHATWOOT_ANDROID_CONVERSATION_CARDS=1` only after staging validation. A subscription must also declare `devicePlatform: Android` and `android_conversation_cards: v1`. Only assigned, participating, and mention events backed by a message in that conversation use the data-only contract. Everything else retains the legacy payload. Direct FCM and Chatwoot Hub use the same sender options; verify Hub forwarding in staging before enabling it. Roll back by removing the environment flag and restarting the sender workers. No production deployment or device acceptance is included.
