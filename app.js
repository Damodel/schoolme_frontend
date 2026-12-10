// if i open the page on my laptop it uses my local server, otherwise render
// TODO: put my real render link here after deploying
const RENDER_URL = 'https://YOUR-APP-NAME.onrender.com';
const isLocal = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
const API_URL = isLocal ? 'http://localhost:3000' : RENDER_URL;

const { createApp } = Vue;

// i save the login token in localStorage so the user stays logged in after refresh
// try/catch because private mode can block localStorage
const TOKEN_KEY = 'schoolme_token';
function loadToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}
function saveToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) { /* ignore */ }
}

createApp({
  data() {
    return {
      siteName: 'Schoolme',
      lessons: [],
      sortAttribute: 'topic', // what to sort by
      sortOrder: 'asc',       // asc or desc

      cart: [],
      page: 'lessons',        // lessons, cart, account or orders

      // checkout form
      name: '',
      phone: '',
      orderMessage: '',

      // search
      searchText: '',
      isSearching: false,     // shows the loader
      searchTimer: null,      // for waiting till the user stops typing
      searchRequest: 0,       // so i can ignore old search replies

      // teachers
      teachers: [],
      selectedTeacherId: '',  // empty means show all

      // accounts (optional, guests can still buy)
      user: null,
      token: loadToken(),
      authMode: 'login',      // login or register
      authName: '',
      authEmail: '',
      authPassword: '',
      authError: '',
      authBusy: false,
      showPassword: false,    // eye icon

      // little pop up message
      toast: null,
      toastTimer: null,
      myOrders: [],
      ordersLoading: false,
    };
  },

  methods: {
    // gets all lessons, or the search results if something is typed
    loadLessons(scrollToResults = false) {
      const isSearch = this.searchText.trim() !== '';
      const url = isSearch
        ? `${API_URL}/search?q=${encodeURIComponent(this.searchText.trim())}`
        : `${API_URL}/lessons`;

      // each request gets a number, if a newer one starts i ignore this one
      const requestNumber = ++this.searchRequest;
      this.isSearching = isSearch;

      fetch(url)
        .then((response) => response.json())
        .then((data) => {
          if (requestNumber !== this.searchRequest) return; // old reply

          // take away the spaces already in my cart
          data.forEach((lesson) => {
            const item = this.findCartItem(lesson._id);
            if (item) lesson.space -= item.quantity;
          });
          this.lessons = data;

          // wait for vue to show the results then scroll down to them
          if (scrollToResults) {
            this.$nextTick(() => {
              this.$refs.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }
        })
        .catch((err) => console.error('Error loading lessons:', err))
        .finally(() => {
          if (requestNumber === this.searchRequest) this.isSearching = false;
        });
    },

    // search button or enter key
    runSearch() {
      clearTimeout(this.searchTimer);
      this.loadLessons(true);
    },

    loadTeachers() {
      fetch(`${API_URL}/teachers`)
        .then((response) => response.json())
        .then((data) => {
          this.teachers = data;
        })
        .catch((err) => console.error('Error loading teachers:', err));
    },

    imageUrl(lesson) {
      return `${API_URL}/images/${lesson.image}`;
    },

    // picks a colour for the card from the subject name (6 colours in style.css)
    cardTheme(lesson) {
      let sum = 0;
      for (const char of lesson.topic) sum += char.charCodeAt(0);
      return 'theme-' + (sum % 6);
    },

    // ----- cart -----

    findCartItem(lessonId) {
      return this.cart.find((item) => item.lessonId === lessonId);
    },

    // adds one space to the cart
    addToCart(lesson) {
      if (lesson.space <= 0) return;

      lesson.space--;

      const item = this.findCartItem(lesson._id);
      if (item) {
        item.quantity++;
        item.spaceLeft = lesson.space;
      } else {
        this.cart.push({
          lessonId: lesson._id,
          topic: lesson.topic,
          location: lesson.location,
          price: lesson.price,
          icon: lesson.icon,
          quantity: 1,
          spaceLeft: lesson.space, // used for the PUT at checkout
        });
      }
    },

    // removes one space and gives it back to the lesson
    removeFromCart(item) {
      const lesson = this.lessons.find((l) => l._id === item.lessonId);
      if (lesson) lesson.space++;

      item.quantity--;
      item.spaceLeft++;
      if (item.quantity === 0) {
        this.cart = this.cart.filter((i) => i !== item);
      }

      // cart empty so go back to lessons
      if (this.cart.length === 0) this.page = 'lessons';
    },

    toggleCart() {
      this.page = this.page === 'cart' ? 'lessons' : 'cart';
      this.orderMessage = '';
    },

    // ----- accounts -----

    // adds the token to the request if logged in
    authHeaders(extra = {}) {
      return this.token ? { ...extra, Authorization: `Bearer ${this.token}` } : extra;
    },

    // pop up message that goes away after 3 seconds
    notify(message, type = 'success') {
      clearTimeout(this.toastTimer);
      this.toast = { message, type };
      this.toastTimer = setTimeout(() => {
        this.toast = null;
      }, 3000);
    },

    openAccount(mode) {
      this.authMode = mode;
      this.clearAuthForm();
      this.page = 'account';
    },

    clearAuthForm() {
      this.authName = '';
      this.authEmail = '';
      this.authPassword = '';
      this.authError = '';
      this.showPassword = false;
    },

    setUser(user, token) {
      this.user = user;
      if (token) {
        this.token = token;
        saveToken(token);
      }
      if (!this.name) this.name = user.name; // fill in the checkout name
    },

    clearUser() {
      this.user = null;
      this.token = '';
      this.myOrders = [];
      saveToken('');
    },

    // log in or sign up
    submitAuth() {
      if (!this.canSubmitAuth) return;
      const isRegister = this.authMode === 'register';
      const body = { email: this.authEmail.trim(), password: this.authPassword };
      if (isRegister) body.name = this.authName.trim();

      this.authBusy = true;
      this.authError = '';

      fetch(`${API_URL}/auth/${isRegister ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        // read the json even if it failed so i can show the error
        .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
        .then(({ ok, data }) => {
          if (!ok) throw new Error(data.error || 'Something went wrong');

          if (isRegister) {
            // signed up, now send them to log in
            this.openAccount('login');
            this.notify('Account created! Please log in.');
            return;
          }

          // logged in, go to the cart if it has stuff, if not go to lessons
          this.setUser(data.user, data.token);
          this.clearAuthForm();
          this.page = this.cart.length > 0 ? 'cart' : 'lessons';
          this.notify(`Welcome back, ${data.user.name}!`);
        })
        .catch((err) => {
          this.authError = err.message;
        })
        .finally(() => {
          this.authBusy = false;
        });
    },

    // checks the saved token still works when the page opens
    loadMe() {
      if (!this.token) return;
      fetch(`${API_URL}/auth/me`, { headers: this.authHeaders() })
        .then((response) => {
          if (!response.ok) throw new Error('Session expired');
          return response.json();
        })
        .then((user) => this.setUser(user))
        .catch(() => this.clearUser());
    },

    logout() {
      fetch(`${API_URL}/auth/logout`, { method: 'POST', headers: this.authHeaders() })
        .catch((err) => console.error(err))
        .finally(() => {
          this.clearUser();
          this.name = '';
          if (this.page === 'orders') this.page = 'lessons';
          this.notify('You have been logged out.', 'info');
        });
    },

    // my past orders
    openOrders() {
      this.page = 'orders';
      this.ordersLoading = true;
      fetch(`${API_URL}/my/orders`, { headers: this.authHeaders() })
        .then((response) => {
          if (response.status === 401) {
            this.clearUser();
            throw new Error('Please log in again');
          }
          return response.json();
        })
        .then((orders) => {
          this.myOrders = orders;
        })
        .catch((err) => {
          console.error(err);
          if (!this.user) this.openAccount('login');
        })
        .finally(() => {
          this.ordersLoading = false;
        });
    },

    orderTotal(order) {
      return order.items.reduce((total, item) => total + item.price * item.spaces, 0);
    },

    formatDate(date) {
      return new Date(date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    },

    // ----- checkout -----

    checkout() {
      if (!this.canCheckout) return;

      const order = {
        name: this.name.trim(),
        phone: this.phone.trim(),
        lessonIDs: this.cart.map((item) => item.lessonId),
        spaces: this.cart.map((item) => item.quantity),
      };

      // 1. POST the order (sends the token too if logged in)
      fetch(`${API_URL}/orders`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(order),
      })
        .then((response) => {
          if (!response.ok) throw new Error('Order could not be saved');
          return response.json();
        })
        // 2. PUT the new spaces for each lesson
        .then(() => {
          const updates = this.cart.map((item) => {
            // if the lesson is hidden by search i use the space saved in the cart
            const lesson = this.lessons.find((l) => l._id === item.lessonId);
            const space = lesson ? lesson.space : item.spaceLeft;
            return fetch(`${API_URL}/lessons/${item.lessonId}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ space }),
            });
          });
          return Promise.all(updates); // wait for all of them
        })
        // 3. show the message and empty everything
        .then(() => {
          this.orderMessage = `Thank you ${order.name}, your order has been submitted!`;
          this.cart = [];
          this.name = '';
          this.phone = '';
        })
        .catch((err) => {
          console.error(err);
          this.orderMessage = 'Sorry, something went wrong. Please try again.';
        });
    },
  },

  computed: {
    // sorts a copy of the lessons, runs again when the dropdowns change
    sortedLessons() {
      const attr = this.sortAttribute;
      const direction = this.sortOrder === 'asc' ? 1 : -1;

      return [...this.lessons].sort((a, b) => {
        if (a[attr] > b[attr]) return 1 * direction;
        if (a[attr] < b[attr]) return -1 * direction;
        return 0;
      });
    },

    // only shows the lessons of the teacher i picked
    visibleLessons() {
      if (!this.selectedTeacherId) return this.sortedLessons;

      const teacher = this.teachers.find((t) => t._id === this.selectedTeacherId);
      if (!teacher) return this.sortedLessons;

      return this.sortedLessons.filter((lesson) => teacher.lessonIDs.includes(lesson._id));
    },

    cartCount() {
      return this.cart.reduce((total, item) => total + item.quantity, 0);
    },

    cartTotal() {
      return this.cart.reduce((total, item) => total + item.price * item.quantity, 0);
    },

    // name is letters only, phone is numbers only
    isNameValid() {
      return /^[A-Za-z\s]+$/.test(this.name.trim());
    },
    isPhoneValid() {
      return /^\d+$/.test(this.phone.trim());
    },
    canCheckout() {
      return this.isNameValid && this.isPhoneValid && this.cart.length > 0;
    },

    // login form checks
    isAuthNameValid() {
      return /^[A-Za-z\s]+$/.test(this.authName.trim());
    },
    isEmailValid() {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.authEmail.trim());
    },
    canSubmitAuth() {
      const nameOk = this.authMode === 'login' || this.isAuthNameValid;
      return nameOk && this.isEmailValid && this.authPassword.length >= 6 && !this.authBusy;
    },
  },

  watch: {
    // waits half a second after typing stops then searches
    searchText() {
      clearTimeout(this.searchTimer);

      if (this.searchText.trim() === '') {
        this.loadLessons();
        return;
      }

      this.isSearching = true;
      this.searchTimer = setTimeout(() => this.loadLessons(true), 500);
    },
  },

  mounted() {
    this.loadLessons();
    this.loadTeachers();
    this.loadMe(); // log back in if there's a saved token
  },
}).mount('#app');
