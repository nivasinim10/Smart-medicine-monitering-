#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DFRobotDFPlayerMini.h>
#include <ArduinoJson.h>

// =====================================================
// 1. WI-FI ENTERPRISE CREDENTIALS
// Enter these locally. Do not share your passwords.
// =====================================================

const char* WIFI_SSID = "MU";
const char* WIFI_IDENTITY = "YOUR_WIFI_IDENTITY";
const char* WIFI_USERNAME = "YOUR_WIFI_USERNAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";


// =====================================================
// 2. SMARTMED BACKEND
// =====================================================

const char* API_BASE =
  "https://smart-medicine-monitering.onrender.com/api/v1";

const char* DEVICE_ID = "SMR-BOX-001";

// Enter the existing registered device key locally.
const char* DEVICE_KEY = "YOUR_DEVICE_KEY";

// =====================================================
// 3. NTP / INDIA STANDARD TIME
// =====================================================

const char* NTP_SERVER_1 = "pool.ntp.org";
const char* NTP_SERVER_2 = "time.google.com";
const char* TIME_ZONE = "IST-5:30";

bool ntpTimeValid = false;

unsigned long lastTimeRetry = 0;
const unsigned long TIME_RETRY_INTERVAL = 60000UL;

// =====================================================
// 4. TIMINGS
// =====================================================

const unsigned long ALARM_DURATION = 30000UL;
const unsigned long WAIT_DURATION = 300000UL;

const unsigned long CONFIG_POLL_INTERVAL = 30000UL;
const unsigned long HEARTBEAT_INTERVAL = 30000UL;
const unsigned long ACK_RETRY_INTERVAL = 30000UL;

const uint8_t MAX_DAILY_EVENTS = 3;

// =====================================================
// 5. HARDWARE PINS
// =====================================================

// OLED
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

#define OLED_ADDRESS_1 0x3C
#define OLED_ADDRESS_2 0x3D

Adafruit_SSD1306 display(
  SCREEN_WIDTH,
  SCREEN_HEIGHT,
  &Wire,
  OLED_RESET
);

bool oledReady = false;
uint8_t oledAddress = OLED_ADDRESS_1;

// DFPlayer Mini
#define DFPLAYER_RX 27
#define DFPLAYER_TX 26

DFRobotDFPlayerMini player;
bool dfPlayerReady = false;

uint16_t activeAudioTrack = 1;

// Button
#define BUTTON_PIN 32

bool lastButtonReading = HIGH;
bool stableButtonState = HIGH;
bool buttonPressedEvent = false;

unsigned long lastDebounceTime = 0;
const unsigned long DEBOUNCE_DELAY = 40UL;

// =====================================================
// 6. BACKEND EVENT STRUCTURE
// =====================================================

struct BackendDoseEvent {
  String eventId;
  String slot;
  String status;
  String medicationName;
  String scheduledTime;

  time_t scheduledEpoch;

  bool valid;
};

BackendDoseEvent doseEvents[MAX_DAILY_EVENTS];

uint8_t doseEventCount = 0;

uint16_t backendAudioTrack = 1;

// Active reminder event
BackendDoseEvent activeEvent;

bool activeEventValid = false;

// Remember events already handled during this boot.
// This prevents repeated reminders for the same event.
String handledEventIds[MAX_DAILY_EVENTS];
uint8_t handledEventCount = 0;

// =====================================================
// 7. REMINDER STATES
// =====================================================

enum ReminderState {
  IDLE,
  FIRST_ALARM,
  FIRST_WAIT,
  SECOND_ALARM,
  SECOND_WAIT,
  MEDICINE_TAKEN,
  MEDICINE_NOT_TAKEN
};

ReminderState reminderState = IDLE;

unsigned long stateStartTime = 0;

// =====================================================
// 8. BACKEND ACKNOWLEDGEMENT
// =====================================================

bool pendingAcknowledgement = false;

String pendingAckSlot;
String pendingAckTimestamp;

unsigned long lastAckAttempt = 0;

// =====================================================
// 9. TIMER VARIABLES
// =====================================================

unsigned long lastConfigPoll = 0;
unsigned long lastHeartbeat = 0;

// =====================================================
// 10. HTTPS REQUEST HELPER
// =====================================================

// Initial integration/testing configuration.
// setInsecure() does not verify the server certificate.
// Replace with certificate validation before production.

bool beginSecureRequest(
  HTTPClient &http,
  WiFiClientSecure &client,
  const String &url
) {
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  client.setInsecure();
  http.setTimeout(8000);

  if (!http.begin(client, url)) {
    Serial.println("HTTPS connection initialization failed.");
    return false;
  }

  http.addHeader("X-Device-Key", DEVICE_KEY);

  return true;
}

// =====================================================
// 11. TIME CONVERSION
// =====================================================

// Backend scheduledTime example:
// 2026-12-02T08:30:00.000Z
//
// This is UTC. Convert it into an epoch timestamp.
// The ESP32 compares epoch timestamps, so local timezone
// conversion is not needed for the comparison.

time_t parseUTCDateTime(const String &value) {
  int year, month, day;
  int hour, minute, second;

  if (sscanf(
        value.c_str(),
        "%4d-%2d-%2dT%2d:%2d:%2d",
        &year,
        &month,
        &day,
        &hour,
        &minute,
        &second
      ) != 6) {
    return 0;
  }

  // Interpret the backend timestamp as UTC.
  // mktime() uses the current timezone, so temporarily set UTC.
  setenv("TZ", "UTC0", 1);
  tzset();

  struct tm utcTime = {};

  utcTime.tm_year = year - 1900;
  utcTime.tm_mon = month - 1;
  utcTime.tm_mday = day;
  utcTime.tm_hour = hour;
  utcTime.tm_min = minute;
  utcTime.tm_sec = second;

  time_t result = mktime(&utcTime);

  // Restore India Standard Time for the OLED/local clock.
  setenv("TZ", TIME_ZONE, 1);
  tzset();

  return result;
}

String currentUTCTimestamp() {
  time_t now = time(nullptr);

  struct tm utcTime;
  gmtime_r(&now, &utcTime);

  char buffer[30];

  strftime(
    buffer,
    sizeof(buffer),
    "%Y-%m-%dT%H:%M:%SZ",
    &utcTime
  );

  return String(buffer);
}

// =====================================================
// 12. VALIDATE DEVICE TIME
// =====================================================

bool checkValidTime() {
  struct tm timeinfo;

  return getLocalTime(&timeinfo, 1000) &&
         timeinfo.tm_year >= (2024 - 1900);
}

// =====================================================
// 13. WI-FI CONNECTION
// =====================================================

bool connectWiFi() {
  Serial.println("Connecting to college Wi-Fi...");

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);

  WiFi.disconnect(false, false);
  delay(500);

  WiFi.begin(
    WIFI_SSID,
    WPA2_AUTH_PEAP,
    WIFI_IDENTITY,
    WIFI_USERNAME,
    WIFI_PASSWORD
  );

  unsigned long startAttempt = millis();

  while (
    WiFi.status() != WL_CONNECTED &&
    millis() - startAttempt < 20000UL
  ) {
    delay(500);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println();
    Serial.println("Wi-Fi connected.");

    Serial.print("IP address: ");
    Serial.println(WiFi.localIP());

    return true;
  }

  Serial.println();
  Serial.println("Wi-Fi connection failed.");

  return false;
}

// =====================================================
// 14. NTP INITIALIZATION
// =====================================================

void initializeTime() {
  Serial.println("Initializing NTP...");

  setenv("TZ", TIME_ZONE, 1);
  tzset();

  if (connectWiFi()) {
    configTzTime(
      TIME_ZONE,
      NTP_SERVER_1,
      NTP_SERVER_2
    );

    unsigned long startAttempt = millis();

    while (millis() - startAttempt < 15000UL) {
      if (checkValidTime()) {
        ntpTimeValid = true;

        struct tm timeinfo;
        getLocalTime(&timeinfo);

        Serial.println("NTP synchronization successful.");
        Serial.println(
          &timeinfo,
          "%d-%m-%Y %I:%M:%S %p"
        );

        return;
      }

      delay(500);
    }
  }

  ntpTimeValid = false;

  Serial.println(
    "NTP synchronization failed; will retry."
  );
}

void retryTimeSync() {
  if (
    ntpTimeValid ||
    millis() - lastTimeRetry < TIME_RETRY_INTERVAL
  ) {
    return;
  }

  lastTimeRetry = millis();

  if (WiFi.status() != WL_CONNECTED) {
    WiFi.reconnect();
    return;
  }

  Serial.println("Retrying NTP synchronization...");

  configTzTime(
    TIME_ZONE,
    NTP_SERVER_1,
    NTP_SERVER_2
  );

  if (checkValidTime()) {
    ntpTimeValid = true;
    Serial.println("NTP synchronization successful.");
  }
}

// =====================================================
// 15. FETCH DAILY DOSE EVENTS
// =====================================================

bool fetchDoseEvents() {
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  WiFiClientSecure client;
  HTTPClient http;

  String url = String(API_BASE) + "/device/dose-state";

  if (!beginSecureRequest(http, client, url)) {
    return false;
  }

  int code = http.GET();

  if (code != 200) {
    Serial.printf(
      "Dose-state request failed: %d\n",
      code
    );

    http.end();
    return false;
  }

  String response = http.getString();

  http.end();

  JsonDocument doc;

  DeserializationError error =
    deserializeJson(doc, response);

  if (error) {
    Serial.print("JSON parsing failed: ");
    Serial.println(error.c_str());

    return false;
  }

  if (
    doc["success"] != true ||
    !doc["events"].is<JsonArray>()
  ) {
    Serial.println("Invalid dose-state response.");
    return false;
  }

  JsonArray events = doc["events"].as<JsonArray>();

  BackendDoseEvent newEvents[MAX_DAILY_EVENTS];

  uint8_t count = 0;

  for (JsonObject item : events) {
    if (count >= MAX_DAILY_EVENTS) {
      break;
    }

    const char* id = item["eventId"] | "";
    const char* slot = item["slot"] | "";
    const char* status = item["status"] | "";
    const char* medication = item["medicationName"] | "";
    const char* scheduled = item["scheduledTime"] | "";

    if (
      strlen(id) == 0 ||
      strlen(slot) == 0 ||
      strlen(status) == 0 ||
      strlen(scheduled) == 0
    ) {
      continue;
    }

    time_t scheduledEpoch =
      parseUTCDateTime(String(scheduled));

    if (scheduledEpoch <= 0) {
      Serial.println("Invalid scheduledTime received.");
      continue;
    }

    newEvents[count].eventId = id;
    newEvents[count].slot = slot;
    newEvents[count].status = status;
    newEvents[count].medicationName = medication;
    newEvents[count].scheduledTime = scheduled;
    newEvents[count].scheduledEpoch = scheduledEpoch;
    newEvents[count].valid = true;

    Serial.printf(
      "Event %u: %s | %s | %s\n",
      count + 1,
      id,
      slot,
      status
    );

    count++;
  }

  // Replace the old event list only after successful parsing.
  for (uint8_t i = 0; i < MAX_DAILY_EVENTS; i++) {
    doseEvents[i].valid = false;
  }

  for (uint8_t i = 0; i < count; i++) {
    doseEvents[i] = newEvents[i];
  }

  doseEventCount = count;

  int track = doc["reminderSound"] | 1;

  if (track < 1 || track > 5) {
    track = 1;
  }

  backendAudioTrack = track;

  Serial.printf(
    "Received %u daily events.\n",
    doseEventCount
  );

  Serial.printf(
    "Selected audio track: %u\n",
    backendAudioTrack
  );

  return true;
}

// =====================================================
// 16. POLL BACKEND
// =====================================================

void pollBackendForSettings() {
  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (
    millis() - lastConfigPoll <
    CONFIG_POLL_INTERVAL
  ) {
    return;
  }

  lastConfigPoll = millis();

  if (fetchDoseEvents()) {
    Serial.println("Backend schedule synchronized.");
  } else {
    Serial.println(
      "Backend synchronization failed; "
      "retaining the previous schedule."
    );
  }
}

// =====================================================
// 17. DEVICE HEARTBEAT
// =====================================================

void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (
    millis() - lastHeartbeat <
    HEARTBEAT_INTERVAL
  ) {
    return;
  }

  lastHeartbeat = millis();

  WiFiClientSecure client;
  HTTPClient http;

  String url =
    String(API_BASE) +
    "/devices/" +
    DEVICE_ID +
    "/heartbeat";

  if (!beginSecureRequest(http, client, url)) {
    return;
  }

  http.addHeader("Content-Type", "application/json");

  JsonDocument doc;

  doc["wifiSignal"] = WiFi.RSSI();

  String body;
  serializeJson(doc, body);

  int code = http.POST(body);

  if (code >= 200 && code < 300) {
    Serial.println("Device heartbeat successful.");
  } else {
    Serial.printf(
      "Heartbeat failed: %d\n",
      code
    );
  }

  http.end();
}

// =====================================================
// 18. REMEMBER HANDLED EVENTS
// =====================================================

bool wasEventHandled(const String &eventId) {
  for (uint8_t i = 0; i < handledEventCount; i++) {
    if (handledEventIds[i] == eventId) {
      return true;
    }
  }

  return false;
}

void rememberHandledEvent(const String &eventId) {
  if (wasEventHandled(eventId)) {
    return;
  }

  if (handledEventCount < MAX_DAILY_EVENTS) {
    handledEventIds[handledEventCount] = eventId;
    handledEventCount++;
  }
}

// =====================================================
// 19. AUDIO CONTROL
// =====================================================

void stopAlert() {
  if (dfPlayerReady) {
    player.stop();
  }
}

void startAlarm(ReminderState alarmState) {
  reminderState = alarmState;
  stateStartTime = millis();

  activeAudioTrack = backendAudioTrack;

  Serial.println("MEDICINE ALERT ACTIVATED.");

  if (
    dfPlayerReady &&
    activeAudioTrack >= 1 &&
    activeAudioTrack <= 9999
  ) {
    player.volume(30);
    player.playMp3Folder(activeAudioTrack);

    Serial.printf(
      "Playing track %u\n",
      activeAudioTrack
    );
  } else {
    Serial.println("DFPlayer unavailable or track invalid.");
  }
}

// =====================================================
// 20. ACKNOWLEDGE DOSE ON BACKEND
// =====================================================

// Existing backend device acknowledgement route uses:
// POST /dose-events/device
// Body: { "slot": "...", "timestamp": "..." }
//
// This endpoint acknowledges by slot and timestamp.
// It does not send eventId because the existing controller
// described in the project uses slot/timestamp.

bool postDoseAcknowledgement() {
  if (
    !pendingAcknowledgement ||
    WiFi.status() != WL_CONNECTED
  ) {
    return false;
  }

  WiFiClientSecure client;
  HTTPClient http;

  String url =
    String(API_BASE) + "/dose-events/device";

  if (!beginSecureRequest(http, client, url)) {
    return false;
  }

  http.addHeader("Content-Type", "application/json");

  JsonDocument doc;

  doc["slot"] = pendingAckSlot;
  doc["timestamp"] = pendingAckTimestamp;

  String body;
  serializeJson(doc, body);

  int code = http.POST(body);

  if (code >= 200 && code < 300) {
    Serial.println(
      "Dose acknowledgement sent successfully."
    );

    pendingAcknowledgement = false;

    http.end();
    return true;
  }

  Serial.printf(
    "Dose acknowledgement failed: %d\n",
    code
  );

  Serial.println(http.getString());

  http.end();
  return false;
}

void queueDoseAcknowledgement() {
  if (!activeEventValid) {
    Serial.println("No active event to acknowledge.");
    return;
  }

  pendingAckSlot = activeEvent.slot;
  pendingAckTimestamp = currentUTCTimestamp();

  pendingAcknowledgement = true;
  lastAckAttempt = millis();

  postDoseAcknowledgement();
}

void retryPendingAcknowledgement() {
  if (!pendingAcknowledgement) {
    return;
  }

  if (
    millis() - lastAckAttempt <
    ACK_RETRY_INTERVAL
  ) {
    return;
  }

  lastAckAttempt = millis();

  postDoseAcknowledgement();
}

// =====================================================
// 21. MEDICINE RESULT ACTIONS
// =====================================================

void markMedicineTaken() {
  stopAlert();

  reminderState = MEDICINE_TAKEN;

  rememberHandledEvent(activeEvent.eventId);

  Serial.println("MEDICINE MARKED AS TAKEN.");

  queueDoseAcknowledgement();
}

void markMedicineNotTaken() {
  stopAlert();

  reminderState = MEDICINE_NOT_TAKEN;

  rememberHandledEvent(activeEvent.eventId);

  Serial.println("MEDICINE REMINDER SEQUENCE COMPLETED.");
  Serial.println(
    "No acknowledgement was received from the button."
  );
}

// =====================================================
// 22. BUTTON DEBOUNCE
// =====================================================

void checkButton() {
  bool reading = digitalRead(BUTTON_PIN);

  if (reading != lastButtonReading) {
    lastDebounceTime = millis();
  }

  if (
    millis() - lastDebounceTime >
    DEBOUNCE_DELAY
  ) {
    if (reading != stableButtonState) {
      stableButtonState = reading;

      if (stableButtonState == LOW) {
        buttonPressedEvent = true;
        Serial.println("BUTTON PRESSED.");
      }
    }
  }

  lastButtonReading = reading;
}

void handleButtonEvent() {
  if (!buttonPressedEvent) {
    return;
  }

  buttonPressedEvent = false;

  if (
    reminderState == FIRST_ALARM ||
    reminderState == FIRST_WAIT ||
    reminderState == SECOND_ALARM ||
    reminderState == SECOND_WAIT
  ) {
    markMedicineTaken();
  }
}

// =====================================================
// 23. DFPLAYER TRACK REPEAT
// =====================================================

void checkDFPlayer() {
  if (
    !dfPlayerReady ||
    !player.available()
  ) {
    return;
  }

  uint8_t type = player.readType();

  player.read();

  if (type == DFPlayerPlayFinished) {
    if (
      (
        reminderState == FIRST_ALARM ||
        reminderState == SECOND_ALARM
      ) &&
      millis() - stateStartTime < ALARM_DURATION
    ) {
      player.playMp3Folder(activeAudioTrack);
    }
  }
}

// =====================================================
// 24. START A DUE REMINDER
// =====================================================

void checkReminderTime() {
  if (!ntpTimeValid || !checkValidTime()) {
    return;
  }

  if (reminderState != IDLE) {
    return;
  }

  time_t now = time(nullptr);

  for (uint8_t i = 0; i < doseEventCount; i++) {
    BackendDoseEvent event = doseEvents[i];

    if (!event.valid) {
      continue;
    }

    // Only upcoming events can start a reminder.
    if (event.status != "UPCOMING") {
      continue;
    }

    if (wasEventHandled(event.eventId)) {
      continue;
    }

    // Do not start before the scheduled time.
    if (now < event.scheduledEpoch) {
      continue;
    }

    // Do not replay a reminder that is already too old.
    // Backend should mark it MISSED after its configured
    // missed-after threshold.
    if (
      now - event.scheduledEpoch >
      11 * 60 + 30
    ) {
      continue;
    }

    activeEvent = event;
    activeEventValid = true;

    Serial.println();
    Serial.println("================================");
    Serial.println("MEDICINE TIME!");
    Serial.print("Medicine: ");
    Serial.println(activeEvent.medicationName);
    Serial.print("Slot: ");
    Serial.println(activeEvent.slot);
    Serial.println("================================");

    startAlarm(FIRST_ALARM);

    break;
  }
}

// =====================================================
// 25. REMINDER SEQUENCE
// =====================================================

void updateReminderSequence() {
  unsigned long elapsed =
    millis() - stateStartTime;

  switch (reminderState) {

    case FIRST_ALARM:
      if (elapsed >= ALARM_DURATION) {
        stopAlert();

        reminderState = FIRST_WAIT;
        stateStartTime = millis();

        Serial.println(
          "First alarm ended. "
          "First 5-minute wait started."
        );
      }
      break;

    case FIRST_WAIT:
      if (elapsed >= WAIT_DURATION) {
        Serial.println(
          "First wait ended. Starting second alarm."
        );

        startAlarm(SECOND_ALARM);
      }
      break;

    case SECOND_ALARM:
      if (elapsed >= ALARM_DURATION) {
        stopAlert();

        reminderState = SECOND_WAIT;
        stateStartTime = millis();

        Serial.println(
          "Second alarm ended. "
          "Final 5-minute wait started."
        );
      }
      break;

    case SECOND_WAIT:
      if (elapsed >= WAIT_DURATION) {
        markMedicineNotTaken();
      }
      break;

    default:
      break;
  }
}

// =====================================================
// 26. OLED INITIALIZATION
// =====================================================

bool checkI2CAddress(uint8_t address) {
  Wire.beginTransmission(address);

  return Wire.endTransmission() == 0;
}

void initializeOLED() {
  Serial.println("Initializing OLED...");

  Wire.begin(21, 22);

  if (checkI2CAddress(OLED_ADDRESS_1)) {
    oledAddress = OLED_ADDRESS_1;
  } else if (checkI2CAddress(OLED_ADDRESS_2)) {
    oledAddress = OLED_ADDRESS_2;
  } else {
    Serial.println("OLED not detected.");
    return;
  }

  if (
    display.begin(
      SSD1306_SWITCHCAPVCC,
      oledAddress
    )
  ) {
    oledReady = true;

    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);

    display.setCursor(0, 20);
    display.println("SMART MEDICINE BOX");

    display.setCursor(0, 35);
    display.println("Initializing...");

    display.display();

    Serial.println("OLED initialized.");
  } else {
    Serial.println("OLED initialization failed.");
  }
}

// =====================================================
// 27. OLED COUNTDOWN
// =====================================================

void displayCountdown(unsigned long remaining) {
  unsigned long totalSeconds =
    (remaining + 999UL) / 1000UL;

  unsigned int minutes =
    totalSeconds / 60UL;

  unsigned int seconds =
    totalSeconds % 60UL;

  char timerString[12];

  snprintf(
    timerString,
    sizeof(timerString),
    "%02u:%02u",
    minutes,
    seconds
  );

  display.setTextSize(2);
  display.setCursor(28, 34);
  display.println(timerString);
}


// =====================================================
// 28. FIND THE NEXT UPCOMING DOSE FOR THE OLED
// =====================================================

int findNextUpcomingDose() {
  if (!ntpTimeValid) return -1;

  time_t now = time(nullptr);
  int nextIndex = -1;
  time_t earliestTime = 0;

  for (uint8_t i = 0; i < doseEventCount; i++) {
    if (!doseEvents[i].valid) continue;
    if (doseEvents[i].status != "UPCOMING") continue;
    if (doseEvents[i].scheduledEpoch <= now) continue;

    if (nextIndex == -1 ||
        doseEvents[i].scheduledEpoch < earliestTime) {
      nextIndex = i;
      earliestTime = doseEvents[i].scheduledEpoch;
    }
  }

  return nextIndex;
}

// =====================================================
// 28. OLED UPDATE
// =====================================================

void updateDisplay() {
  if (!oledReady) {
    return;
  }

  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);

  display.setCursor(0, 0);
  display.println("SMART MEDICINE BOX");

  display.drawLine(
    0, 12, 127, 12,
    SSD1306_WHITE
  );

  unsigned long elapsed =
    millis() - stateStartTime;

  unsigned long remaining = 0;

  switch (reminderState) {

    case IDLE: {
      if (!ntpTimeValid) {
        display.setCursor(0, 24);
        display.println("TIME NOT SYNCED");

        display.setCursor(0, 40);
        display.println("Checking Wi-Fi...");
        break;
      }

      struct tm timeinfo;

      if (!getLocalTime(&timeinfo, 10)) {
        break;
      }

      char timeString[20];
      char dateString[20];

      strftime(
        timeString,
        sizeof(timeString),
        "%I:%M %p",
        &timeinfo
      );

      strftime(
        dateString,
        sizeof(dateString),
        "%d-%m-%Y",
        &timeinfo
      );

      // Current time
      display.setTextSize(2);
      display.setCursor(0, 15);
      display.println(timeString);

      // Current date
      display.setTextSize(1);
      display.setCursor(0, 34);
      display.println(dateString);

      display.drawLine(
        0, 44, 127, 44,
        SSD1306_WHITE
      );

      // Display the next upcoming dose
      int nextIndex = findNextUpcomingDose();

      if (nextIndex >= 0) {
        BackendDoseEvent &nextDose = doseEvents[nextIndex];

        struct tm doseTime;
        localtime_r(&nextDose.scheduledEpoch, &doseTime);

        char doseTimeString[16];

        strftime(
          doseTimeString,
          sizeof(doseTimeString),
          "%I:%M %p",
          &doseTime
        );

        display.setCursor(0, 47);
        display.print("NEXT: ");
        display.println(doseTimeString);

        display.setCursor(0, 57);
        display.print(nextDose.medicationName);
      } else {
        display.setCursor(0, 49);
        display.println("NEXT DOSE");

        display.setCursor(0, 58);
        display.println("No upcoming dose");
      }

      break;
    }

    case FIRST_ALARM:
      display.setTextSize(2);

      display.setCursor(12, 20);
      display.println("MEDICINE");

      display.setCursor(30, 42);
      display.println("TIME!");

      break;

    case FIRST_WAIT:
      remaining =
        elapsed >= WAIT_DURATION
          ? 0
          : WAIT_DURATION - elapsed;

      display.setCursor(0, 18);
      display.println("TAKE YOUR MEDICINE");

      display.setCursor(0, 27);
      display.println("First reminder");

      displayCountdown(remaining);

      break;

    case SECOND_ALARM:
      display.setTextSize(2);

      display.setCursor(5, 20);
      display.println("SECOND");

      display.setCursor(12, 42);
      display.println("ALERT!");

      break;

    case SECOND_WAIT:
      remaining =
        elapsed >= WAIT_DURATION
          ? 0
          : WAIT_DURATION - elapsed;

      display.setCursor(0, 18);
      display.println("MEDICINE REMINDER");

      display.setCursor(0, 27);
      display.println("Final waiting time");

      displayCountdown(remaining);

      break;

    case MEDICINE_TAKEN:
      display.setTextSize(2);

      display.setCursor(5, 20);
      display.println("MEDICINE");

      display.setCursor(17, 42);
      display.println("TAKEN!");

      break;

    case MEDICINE_NOT_TAKEN:
      display.setTextSize(2);

      display.setCursor(5, 20);
      display.println("MEDICINE");

      display.setCursor(5, 42);
      display.println("NOT TAKEN");

      break;
  }

  display.display();
}

// =====================================================
// 29. SETUP
// =====================================================

void setup() {
  Serial.begin(115200);

  Serial.println();
  Serial.println("==============================");
  Serial.println("SMART MEDICINE REMINDER BOX");
  Serial.println("==============================");

  pinMode(BUTTON_PIN, INPUT_PULLUP);

  initializeOLED();

  initializeTime();

  // DFPlayer
  Serial2.begin(
    9600,
    SERIAL_8N1,
    DFPLAYER_RX,
    DFPLAYER_TX
  );

  Serial.println("Initializing DFPlayer...");

  if (player.begin(Serial2)) {
    dfPlayerReady = true;

    player.volume(30);

    Serial.println(
      "DFPlayer initialized successfully."
    );
  } else {
    dfPlayerReady = false;

    Serial.println(
      "DFPlayer initialization failed."
    );
  }

  if (WiFi.status() == WL_CONNECTED) {
    fetchDoseEvents();
    sendHeartbeat();
  }

  // Allow an immediate first poll and heartbeat.
  lastConfigPoll =
    millis() - CONFIG_POLL_INTERVAL;

  lastHeartbeat =
    millis() - HEARTBEAT_INTERVAL;

  updateDisplay();

  Serial.println();
  Serial.println("SYSTEM INITIALIZATION COMPLETE.");
  Serial.println("Waiting for scheduled medicine events.");
}

// =====================================================
// 30. MAIN LOOP
// =====================================================

void loop() {
  checkButton();

  handleButtonEvent();

  pollBackendForSettings();

  sendHeartbeat();

  retryPendingAcknowledgement();

  checkReminderTime();

  checkDFPlayer();

  updateReminderSequence();

  retryTimeSync();

  static unsigned long lastDisplayUpdate = 0;

  if (
    millis() - lastDisplayUpdate >= 250UL
  ) {
    lastDisplayUpdate = millis();

    updateDisplay();
  }

  delay(5);
}
