# ARROW - Smart LMS Assistant
# نظام ARROW - المساعد الذكي لأنظمة إدارة التعلم

> Intelligent university LMS integration system
> 
> نظام تكامل ذكي مع أنظمة إدارة التعلم الجامعية

---

## Overview | نظرة عامة

**English:**

ARROW is an intelligent notification and chatbot system that seamlessly integrates with university Learning Management Systems (LMS). It sends real-time alerts to students via WhatsApp and Telegram about exams, assignments, and deadlines, while providing an intelligent chatbot that answers queries by fetching live data from the university portal.

**العربية:**

ARROW هو نظام إشعارات وروبوت محادثة ذكي يتكامل بسلاسة مع أنظمة إدارة التعلم الجامعية (LMS). يرسل تنبيهات فورية للطلاب عبر WhatsApp و Telegram حول الامتحانات والواجبات والمواعيد النهائية، مع توفير روبوت محادثة ذكي يجيب على الاستفسارات من خلال جلب البيانات المباشرة من بوابة الجامعة.

---

## Key Features | المميزات الرئيسية

### 1. Multi-Platform Notifications | إشعارات متعددة المنصات

**English:**
- Automated alerts sent directly to WhatsApp and Telegram
- Real-time synchronization with university LMS
- Customizable notification preferences
- Smart filtering to avoid notification spam

**العربية:**
- تنبيهات تلقائية ترسل مباشرة إلى WhatsApp و Telegram
- مزامنة فورية مع نظام إدارة التعلم الجامعي
- تفضيلات إشعارات قابلة للتخصيص
- تصفية ذكية لتجنب الإشعارات المزعجة

### 2. Smart Scheduling | الجدولة الذكية

**English:**
- Intelligent exam and deadline reminders
- Countdown notifications (e.g., "Exam in 1 hour")
- Custom reminder times based on student preferences
- Automatic timezone handling

**العربية:**
- تذكيرات ذكية للامتحانات والمواعيد النهائية
- إشعارات العد التنازلي (مثل "امتحان بعد ساعة واحدة")
- أوقات تذكير مخصصة بناءً على تفضيلات الطالب
- معالجة تلقائية للمناطق الزمنية

### 3. AI Chatbot | روبوت المحادثة الذكي

**English:**
- Interactive bot that answers student queries
- Fetches real-time data from university portal
- Natural language understanding
- 24/7 availability

**العربية:**
- روبوت تفاعلي يجيب على استفسارات الطلاب
- يجلب البيانات الفورية من بوابة الجامعة
- فهم اللغة الطبيعية
- متاح على مدار الساعة

### 4. Web Scraping | استخراج البيانات

**English:**
- Automated data extraction from university portals
- Handles dynamic content and authentication
- Scheduled periodic updates
- Error handling and retry mechanisms

**العربية:**
- استخراج تلقائي للبيانات من بوابات الجامعة
- يتعامل مع المحتوى الديناميكي والمصادقة
- تحديثات دورية مجدولة
- معالجة الأخطاء وآليات إعادة المحاولة

### 5. Real-time Sync | المزامنة الفورية

**English:**
- Instant updates when new content is posted on LMS
- Push notifications for urgent announcements
- Grade updates and result notifications
- Course material availability alerts

**العربية:**
- تحديثات فورية عند نشر محتوى جديد على LMS
- إشعارات فورية للإعلانات العاجلة
- تحديثات الدرجات وإشعارات النتائج
- تنبيهات توفر مواد المقرر

---

## Tech Stack | التقنيات المستخدمة

### Backend

**English:**
- **FastAPI** - Modern Python web framework
- **Python 3.9+** - Core programming language
- **APScheduler** - Task scheduling for periodic scraping
- **Asyncio** - Asynchronous operations

**العربية:**
- **FastAPI** - إطار عمل ويب Python حديث
- **Python 3.9+** - لغة البرمجة الأساسية
- **APScheduler** - جدولة المهام للاستخراج الدوري
- **Asyncio** - العمليات غير المتزامنة

### Web Scraping

**English:**
- **BeautifulSoup4** - HTML parsing
- **Selenium** - Dynamic content handling
- **Requests** - HTTP library
- **lxml** - Fast XML and HTML processing

**العربية:**
- **BeautifulSoup4** - تحليل HTML
- **Selenium** - التعامل مع المحتوى الديناميكي
- **Requests** - مكتبة HTTP
- **lxml** - معالجة سريعة لـ XML و HTML

### Messaging APIs

**English:**
- **WhatsApp Business API** - WhatsApp integration
- **Telegram Bot API** - Telegram integration
- **python-telegram-bot** - Telegram bot framework
- **Twilio API** - Alternative messaging service

**العربية:**
- **WhatsApp Business API** - التكامل مع WhatsApp
- **Telegram Bot API** - التكامل مع Telegram
- **python-telegram-bot** - إطار عمل روبوت Telegram
- **Twilio API** - خدمة مراسلة بديلة

### Database

**English:**
- **SQLite / PostgreSQL** - Data storage and caching
- **SQLAlchemy** - ORM
- **Alembic** - Database migrations

**العربية:**
- **SQLite / PostgreSQL** - تخزين البيانات والتخزين المؤقت
- **SQLAlchemy** - ORM
- **Alembic** - ترحيل قاعدة البيانات

### DevOps

**English:**
- **Docker** - Containerization
- **Docker Compose** - Multi-container orchestration
- **GitHub Actions** - CI/CD
- **systemd** - Service management

**العربية:**
- **Docker** - الحاويات
- **Docker Compose** - تنسيق الحاويات المتعددة
- **GitHub Actions** - CI/CD
- **systemd** - إدارة الخدمات

---

## Use Cases | حالات الاستخدام

**English:**

1. **Exam Notifications**: "You have a Software Engineering exam in 1 hour!"
2. **Assignment Reminders**: Alerts for upcoming submission deadlines
3. **Grade Updates**: Instant notifications when grades are posted
4. **Q&A Support**: "What's my GPA?" - Bot fetches and replies instantly
5. **Schedule Queries**: "What classes do I have tomorrow?"
6. **Material Alerts**: "New lecture notes uploaded for Database Systems"

**العربية:**

1. **إشعارات الامتحانات**: "لديك امتحان هندسة برمجيات بعد ساعة واحدة!"
2. **تذكيرات الواجبات**: تنبيهات للمواعيد النهائية للتسليم القادمة
3. **تحديثات الدرجات**: إشعارات فورية عند نشر الدرجات
4. **دعم الأسئلة والأجوبة**: "ما هو معدلي التراكمي؟" - الروبوت يجلب ويجيب فوراً
5. **استعلامات الجدول**: "ما هي المحاضرات التي لدي غداً؟"
6. **تنبيهات المواد**: "تم تحميل ملاحظات محاضرة جديدة لأنظمة قواعد البيانات"

---

## Installation | التثبيت

### Prerequisites | المتطلبات الأساسية

**English:**
- Python 3.9+
- Redis (optional, for caching)
- WhatsApp Business API access
- Telegram Bot Token

**العربية:**
- Python 3.9 أو أحدث
- Redis (اختياري، للتخزين المؤقت)
- وصول إلى WhatsApp Business API
- رمز روبوت Telegram

### Setup | الإعداد

```bash
