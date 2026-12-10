# Run against the patched upstream sender; no Rails application or network is required.
require 'json'
require 'uri'
require 'ostruct'
require 'time'

def Time.zone
  self
end

class Object
  def blank?
    nil? || (is_a?(String) && match?(/\A[[:space:]]*\z/))
  end

  def presence
    self unless blank?
  end
end

module Rails
  def self.application
    OpenStruct.new(routes: OpenStruct.new(url_helpers: Module.new))
  end
end

class Class
  def pattr_initialize(*)
    attr_accessor :notification
  end

  def delegate(*names, to:)
    names.each { |name| define_method(name) { public_send(to).public_send(name) } }
  end
end

class Notification
  class PushNotificationService; end
end

class Message
  attr_accessor :id, :conversation_id, :created_at

  def initialize(id, conversation_id, created_at)
    @id, @conversation_id, @created_at = id, conversation_id, created_at
  end
end

load ARGV.fetch(0)

def assert(value, message)
  raise message unless value
end

conversation = OpenStruct.new(id: 99, account_id: 12, display_id: 34, contact: OpenStruct.new(name: 'Cliente'))
message = Message.new(56, 99, Time.at(Rational(1_700_000_000_123, 1000)))
user = OpenStruct.new(id: 78)
notification = OpenStruct.new(user: user, conversation: conversation, secondary_actor: message,
                              notification_type: 'assigned_conversation_new_message',
                              push_message_title: 'Título', push_message_body: 'Olá', fcm_push_data: { id: 1 })
subscription = OpenStruct.new(subscription_attributes: { 'push_token' => 'token', 'devicePlatform' => 'Android',
                                                          'android_conversation_cards' => 'v1' })
service = Notification::PushNotificationService.new
service.notification = notification
service.define_singleton_method(:push_url) { 'https://example.test:8443/app/accounts/12/conversations/34?x=1' }
options = -> { service.send(:fcm_options, subscription) }
legacy = -> { options.call.key?(:notification) && options.call.key?(:apns) && options.call[:data].key?(:payload) }

ENV.delete('CHATWOOT_ANDROID_CONVERSATION_CARDS')
assert(legacy.call, 'disabled flag must preserve legacy payload')
legacy_options = options.call
ENV['CHATWOOT_ANDROID_CONVERSATION_CARDS'] = '1'
card = options.call
assert(card.keys.sort == %i[android data token], 'card must be data-only')
assert(card[:android] == { priority: 'high' }, 'card priority')
assert(card[:data] == { cw_card: 'v1', cw_account: '12', cw_conversation: '34', cw_message: '56',
                        cw_recipient: '78', cw_created_ms: '1700000000123', cw_title: 'Cliente',
                        cw_body: 'Olá', cw_origin: 'https://example.test:8443' }, 'card fields')
assert(card[:data].values.all? { |value| value.is_a?(String) }, 'all values must be strings')
conversation.contact.name = '  '
assert(options.call[:data][:cw_title] == 'Título', 'blank contact name must use legacy title')
conversation.contact = nil
assert(options.call[:data][:cw_title] == 'Título', 'missing contact must use legacy title')
conversation.contact = OpenStruct.new(name: 'Cliente')
conversation.contact.name = ' ' * 255 + '🙂'
assert(legacy.call, 'title blank after UTF-8 truncation must stay legacy')
conversation.contact.name = nil
notification.push_message_title = " \t"
assert(legacy.call, 'blank fallback title must stay legacy')
notification.push_message_title = 'Título'
conversation.contact.name = 'Cliente'
notification.push_message_body = ''
assert(legacy.call, 'empty body must stay legacy')
notification.push_message_body = ' ' * 2047 + '🙂'
assert(legacy.call, 'body blank after UTF-8 truncation must stay legacy')
notification.push_message_body = 'Anexo'
assert(options.call[:data][:cw_body] == 'Anexo', 'nonblank attachment preview must use card')
notification.push_message_body = 'Olá'

if ARGV[1]
  $LOADED_FEATURES.concat(%w[faraday.rb googleauth.rb])
  load ARGV[1]
  module Faraday
    def self.post(_url)
      request = OpenStruct.new(headers: {})
      yield request
      $fcm_request_body = JSON.parse(request.body)
      OpenStruct.new(body: '{}', headers: {}, status: 200)
    end
  end
  client = FCM.new(nil, '', 'test')
  client.define_singleton_method(:jwt_token) { 'fake-token' }
  client.send_v1(card)
  assert($fcm_request_body == { 'message' => JSON.parse(JSON.generate(card)) }, 'FCM card JSON shape')
  client.send_v1(legacy_options)
  assert($fcm_request_body == { 'message' => JSON.parse(JSON.generate(legacy_options)) }, 'FCM legacy JSON shape')
  assert($fcm_request_body['message'].keys.sort == %w[android apns data fcm_options notification token], 'legacy keys')
end

%w[participating_conversation_new_message conversation_mention].each do |type|
  notification.notification_type = type
  assert(options.call[:data][:cw_message] == '56', "#{type} must use the message actor")
end
%w[conversation_creation conversation_assignment voice_call_missed sla_missed_next_response].each do |type|
  notification.notification_type = type
  assert(legacy.call, "#{type} must stay legacy")
end
notification.notification_type = 'assigned_conversation_new_message'
subscription.subscription_attributes.delete('android_conversation_cards')
assert(legacy.call, 'old client must stay legacy')
subscription.subscription_attributes['android_conversation_cards'] = 'v2'
assert(legacy.call, 'unknown capability must stay legacy')
subscription.subscription_attributes['android_conversation_cards'] = 'v1'
subscription.subscription_attributes['devicePlatform'] = 'iOS'
assert(legacy.call, 'iOS must stay legacy')
subscription.subscription_attributes['devicePlatform'] = 'Android'
notification.secondary_actor = user
assert(legacy.call, 'non-message actor must stay legacy')
notification.secondary_actor = message
message.conversation_id = 100
assert(legacy.call, 'message from another conversation must stay legacy')
message.conversation_id = 99
message.id = nil
assert(legacy.call, 'missing ID must stay legacy')
message.id = 56
message.created_at = nil
assert(legacy.call, 'missing timestamp must stay legacy')
message.created_at = Time.now
service.define_singleton_method(:push_url) { 'not a valid URL' }
assert(legacy.call, 'invalid origin must stay legacy')
service.define_singleton_method(:push_url) { 'https://example.test/app' }
conversation.contact.name = 'é' * 500
notification.push_message_title = 'é' * 500
notification.push_message_body = '🙂' * 2000
card = options.call
assert(card[:data][:cw_title].valid_encoding? && card[:data][:cw_body].valid_encoding?, 'UTF-8 must remain valid')
assert(card[:data][:cw_title].bytesize <= 256 && card[:data][:cw_body].bytesize <= 2048, 'preview limits')
assert(JSON.generate(card[:data]).bytesize <= 3500, 'payload size limit')
notification.push_message_body = "\u0000" * 2048
assert(legacy.call, 'oversized JSON must stay legacy')
puts 'Sender contract passed'
