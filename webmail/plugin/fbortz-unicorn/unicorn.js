(() => {
	const parts = ['head', 'head-back', 'ear', 'neck', 'horn', 'horn-shadow', 'sunglass', 'sunglass uc-right',
		'hair-top', 'mane', 'mane-two', 'mane-three', 'mane-four', 'mane-five', 'mane-six',
		'shadow', 'hand', 'popsicle', 'stick', 'pop-shadow'];
	const html = '<div class="fb-unicorn" role="img" aria-label="Unicorn Mail"><div class="fb-unicorn-art">'
		+ parts.map(p => `<div class="uc-${p}"></div>`).join('') + '</div></div>';

	// Einhorn als erstes Element in die Login-Box, die Felder in einen eigenen Container daneben.
	// Die Knoten werden nur verschoben, ihre Bindungen und Ereignisse bleiben erhalten.
	const addUnicorn = dom => {
		const form = dom?.querySelector('form');
		if (form && !form.querySelector('.fb-unicorn')) {
			const fields = document.createElement('div');
			fields.className = 'fb-login-fields';
			fields.append(...form.children);
			form.append(fields);
			form.insertAdjacentHTML('afterbegin', html);
		}
	};

	addEventListener('rl-view-model', e => {
		if ('Login' === e.detail?.viewModelTemplateID) {
			addUnicorn(e.detail.viewModelDom);
		}
	});
})();
